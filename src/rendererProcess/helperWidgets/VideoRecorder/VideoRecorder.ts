import { v4 as uuidv4 } from "uuid";
import { DisplayWindowClient } from "../../windows/DisplayWindow/DisplayWindowClient";
import { joinFilePath } from "../../../common/filePath";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import { Log } from "../../../common/Log";
import { arrayBufferToBase64 } from "../../../common/GlobalMethods";
import { EpicsDate } from "../../../common/EpicsDate";
import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";

// a WebSocket message must be smaller than 100 MB, so the video is sent in parts of this size [byte]
const videoPartSize = 8 * 1024 * 1024;

// a recording is saved in pieces of this length [ms]: as a whole it would need gigabytes of memory after some hours
const pieceDuration = 5 * 1000;

// a recording ends when this much of it waits to be saved [byte], this is a quarter of an hour without a connection
const maxUnsavedSize = 256 * 1024 * 1024;

export class VideoRecorder {
    private _sourceId: string = "";
    // The pieces are saved one after the other, also those of a recording that ends when the next one begins. The result
    // is false if a part of the video is lost.
    private _lastSave: Promise<boolean> = Promise.resolve(true);
    // the number and the total size [byte] of the pieces that are not saved yet
    private _numUnsaved = 0;
    private _unsavedSize = 0;
    // gets the answer of the main process for the part that was sent last
    private _handleReply: ((data: IpcMainProcToDispWin["save-video-file-reply"]) => void) | undefined = undefined;
    status: "recording" | "stop" = "stop";
    recorder: MediaRecorder | undefined;
    divId: string = "";
    counterInterval: undefined | NodeJS.Timeout;
    _displayWindowClient: DisplayWindowClient;

    constructor(displayWindowClient: DisplayWindowClient) {
        this._displayWindowClient = displayWindowClient;
    }

    start = async (folder: string) => {
        if (this.status === "recording" || this.recorder !== undefined) {
            Log.error("Already recording, start failed");
            return;
        }
        let stream: MediaStream | undefined = undefined;
        // the browser goes on capturing the window until each track is stopped
        const stopCapture = () => stream?.getTracks().forEach((track) => track.stop());
        try {
            Log.info("start recording");
            this.status = "recording";
            const capture: MediaStream = await (navigator.mediaDevices as any).getUserMedia({
                audio: false,
                video: {
                    mandatory: {
                        chromeMediaSource: "desktop",
                        chromeMediaSourceId: this.getSourceId(),
                    },
                },
            });
            stream = capture;
            this.recorder = new MediaRecorder(capture, { mimeType: "video/webm" });
            const { savePiece, breakOff } = this.createFile(folder, this.recorder);
            this.recorder.addEventListener("dataavailable", (event: BlobEvent) => savePiece(event.data));
            this.recorder.addEventListener("error", (event) => breakOff(`${(event as ErrorEvent).error}`));
            this.recorder.addEventListener("stop", () => {
                Log.info("Video recording stopped");
                stopCapture();
                // the recording also ends when the system ends the capture
                this.removeRecordingSign();
                this.status = "stop";
                this.recorder = undefined;
                savePiece(undefined);
            });
            this.recorder.start(pieceDuration);

            // show a red disk on top-left
            const recordingSignDiv = document.createElement("div");
            this.divId = uuidv4();
            recordingSignDiv.id = this.divId;
            recordingSignDiv.style["position"] = "absolute";
            recordingSignDiv.style["top"] = "10px";
            recordingSignDiv.style["left"] = "10px";
            recordingSignDiv.style["width"] = "30px";
            recordingSignDiv.style["height"] = "30px";
            recordingSignDiv.style["display"] = "inline-flex";
            recordingSignDiv.style["justifyContent"] = "center";
            recordingSignDiv.style["alignItems"] = "center";
            recordingSignDiv.style["backgroundColor"] = "red";
            recordingSignDiv.style["borderRadius"] = "50%";
            recordingSignDiv.style["border"] = "solid 3px white";
            recordingSignDiv.style["color"] = "white";
            recordingSignDiv.style["fontFamily"] = defaultFontFamily;
            recordingSignDiv.style["fontSize"] = `${defaultFontSize}px`;
            recordingSignDiv.style["fontStyle"] = defaultFontStyle;
            recordingSignDiv.style["fontWeight"] = defaultFontWeight;
            recordingSignDiv.addEventListener("click", () => {
                Log.info("stop recording");
                this.stop();
            });

            let count = 0;
            recordingSignDiv.innerText = `${count}`;
            this.counterInterval = setInterval(() => {
                count++;
                recordingSignDiv.innerText = `${count}`;
            }, 1000)
            recordingSignDiv.addEventListener("mouseover", () => {
                recordingSignDiv.style["cursor"] = "pointer";
                recordingSignDiv.style["outline"] = "solid 3px red";
            });
            recordingSignDiv.addEventListener("mouseleave", () => {
                recordingSignDiv.style["cursor"] = "default";
                recordingSignDiv.style["outline"] = "none";
            });
            document.body.append(recordingSignDiv);
        } catch (e) {
            Log.error(e);
            stopCapture();
            this.removeRecordingSign();
            this.recorder = undefined;
            this.status = "stop";
            this.showError("Cannot record this window", [`${e}`]);
        }
    };

    private showError = (message: string, rawMessages: string[] = []) => {
        this.getDisplayWindowClient().getPrompt().createElement("dialog-message-box", {
            messageType: "error",
            humanReadableMessages: [message],
            rawMessages: rawMessages,
        });
    };

    private removeRecordingSign = () => {
        document.getElementById(this.divId)?.remove();
        clearInterval(this.counterInterval);
    };

    stop = () => {
        this.removeRecordingSign();
        this.recorder?.stop();
    };

    /** Whether a part of a video would be lost if the window closed now. */
    isBusy = (): boolean => {
        return this.recorder !== undefined || this._numUnsaved > 0;
    };

    /**
     * End the recording, and wait until everything is saved.
     *
     * @returns false if a part of the video is lost, the user got an error message
     */
    finish = async (): Promise<boolean> => {
        const recorder = this.recorder;
        if (recorder !== undefined) {
            const isStopped = new Promise((resolve) => recorder.addEventListener("stop", resolve, { once: true }));
            this.stop();
            await isStopped;
        }
        return this._lastSave;
    };

    /**
     * Start a new video file.
     *
     * @param folder already checked: exist and writable
     *
     * @returns `savePiece` saves the next piece of the recording, or finishes the file if there is none. `breakOff` ends
     *          the recording because of a problem, the user is told when the pieces until then are saved.
     */
    private createFile = (folder: string, recorder: MediaRecorder) => {
        const fileName = joinFilePath(folder, "TDM-video-clip-" + EpicsDate.fromNow().toStringAsFileName() + ".webm");
        let savedSize = 0;
        let isBroken = false;
        let problem: string | undefined = undefined;

        const stopRecorder = () => {
            // the next recording may be running already
            if (this.recorder === recorder) {
                this.stop();
            }
        };

        const breakOff = (reason: string) => {
            problem ??= reason;
            stopRecorder();
        };

        const save = async (piece: Blob | undefined): Promise<boolean> => {
            if (isBroken) {
                return false;
            }
            try {
                if (piece === undefined) {
                    if (savedSize === 0) {
                        throw new Error(problem ?? "The recording is empty");
                    }
                    if (problem === undefined) {
                        return await this.sendPart(fileName, new Blob([]), savedSize, true);
                    }
                    this.showError("Failed to record video.", [problem, `The video until then is in ${fileName}`]);
                    return false;
                }
                for (let start = 0; start < piece.size; start += videoPartSize) {
                    const part = piece.slice(start, start + videoPartSize);
                    if (!await this.sendPart(fileName, part, savedSize, false)) {
                        // the main process has told the user
                        isBroken = true;
                        stopRecorder();
                        return false;
                    }
                    savedSize += part.size;
                }
                return true;
            } catch (e) {
                isBroken = true;
                stopRecorder();
                Log.error("Failed to save video", fileName, e);
                this.showError("Failed to record video.");
                // nothing is lost if nothing was recorded
                return piece === undefined && savedSize === 0;
            }
        };

        const savePiece = (piece: Blob | undefined) => {
            const size = piece?.size ?? 0;
            this._numUnsaved++;
            this._unsavedSize += size;
            this._lastSave = this._lastSave.then(() => save(piece)).finally(() => {
                this._numUnsaved--;
                this._unsavedSize -= size;
            });
            if (this._unsavedSize > maxUnsavedSize) {
                breakOff("The video could not be saved as fast as it was recorded.");
            }
        };

        return { savePiece, breakOff };
    }

    /**
     * Send a part of a video, and wait until it is in the file.
     *
     * @param position where the part starts in the file [byte]
     *
     * @returns false if the main process cannot save it
     */
    private sendPart = async (fileName: string, part: Blob, position: number, isLastPart: boolean): Promise<boolean> => {
        const displayWindowClient = this.getDisplayWindowClient();
        const ipcManager = displayWindowClient.getIpcManager();
        const fileContents = arrayBufferToBase64(await part.arrayBuffer()); // send base64 data
        const reply = new Promise<boolean>((resolve) => {
            this._handleReply = (data) => {
                if (data.fileName === fileName && data.position === position) {
                    resolve(data.isSaved);
                }
            };
        });
        let lastConnection: WebSocket | undefined = undefined;
        let isSaved: boolean | undefined = undefined;
        while (isSaved === undefined) {
            const connection = ipcManager.getWebSocketClient();
            // The part or its answer is lost when the connection breaks off, so it is sent again with the next one. The
            // main process does not write it twice.
            if (connection?.readyState === WebSocket.OPEN && connection !== lastConnection) {
                lastConnection = connection;
                ipcManager.sendFromRendererProcess("save-video-file", {
                    displayWindowId: displayWindowClient.getWindowId(),
                    fileName: fileName,
                    fileContents: fileContents,
                    isFirstPart: position === 0,
                    isLastPart: isLastPart,
                    position: position,
                });
            }
            isSaved = await Promise.race([reply, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1000))]);
        }
        return isSaved;
    }

    handleSaveVideoFileReply = (data: IpcMainProcToDispWin["save-video-file-reply"]) => {
        this._handleReply?.(data);
    };

    // --------------------- getters and setters ---------------------

    getDisplayWindowClient = () => {
        return this._displayWindowClient;
    }

    getSourceId = () => {
        return this._sourceId;
    };

    setSourceId = (newId: string) => {
        this._sourceId = newId;
    };
}
