import { v4 as uuidv4 } from "uuid";
import { DisplayWindowClient } from "../../windows/DisplayWindow/DisplayWindowClient";
import { joinFilePath } from "../../../common/filePath";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import { Log } from "../../../common/Log";
import { arrayBufferToBase64 } from "../../../common/GlobalMethods";
import { EpicsDate } from "../../../common/EpicsDate";

// a WebSocket message must be smaller than 100 MB, so the video is sent in parts of this size [byte]
const videoPartSize = 8 * 1024 * 1024;

// a recording is saved in pieces of this length [ms]: as a whole it would need gigabytes of memory after some hours
const pieceDuration = 5 * 1000;

export class VideoRecorder {
    private _sourceId: string = "";
    // the pieces are saved one after the other, also those of a recording that ends when the next one begins
    private _lastSave: Promise<void> = Promise.resolve();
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
            const savePiece = this.createFile(folder);
            this.recorder.addEventListener("dataavailable", (event: BlobEvent) => savePiece(event.data));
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
        }
    };

    private removeRecordingSign = () => {
        document.getElementById(this.divId)?.remove();
        clearInterval(this.counterInterval);
    };

    stop = () => {
        this.removeRecordingSign();
        this.recorder?.stop();
    };

    /**
     * Start a new video file.
     *
     * @param folder already checked: exist and writable
     *
     * @returns a function that saves the next piece of the recording, or finishes the file if there is none
     */
    private createFile = (folder: string): (piece: Blob | undefined) => void => {
        const fileName = joinFilePath(folder, "TDM-video-clip-" + EpicsDate.fromNow().toStringAsFileName() + ".webm");
        let savedSize = 0;
        let isBroken = false;

        const save = async (piece: Blob | undefined) => {
            if (isBroken) {
                return;
            }
            try {
                if (piece === undefined) {
                    if (savedSize === 0) {
                        throw new Error("The recording is empty");
                    }
                    await this.sendPart(fileName, new Blob([]), false, true);
                    return;
                }
                for (let start = 0; start < piece.size; start += videoPartSize) {
                    const part = piece.slice(start, start + videoPartSize);
                    await this.sendPart(fileName, part, savedSize === 0, false);
                    savedSize += part.size;
                }
            } catch (e) {
                isBroken = true;
                Log.error("Failed to save video", fileName, e);
                this.getDisplayWindowClient().getPrompt().createElement(
                    "dialog-message-box",
                    {
                        messageType: "error",
                        humanReadableMessages: ["Failed to record video."],
                        rawMessages: [],
                    }
                )
            }
        };
        return (piece) => {
            this._lastSave = this._lastSave.then(() => save(piece));
        };
    }

    private sendPart = async (fileName: string, part: Blob, isFirstPart: boolean, isLastPart: boolean) => {
        const displayWindowClient = this.getDisplayWindowClient();
        const ipcManager = displayWindowClient.getIpcManager();
        const fileContents = arrayBufferToBase64(await part.arrayBuffer()); // send base64 data
        // a part that gets lost while the window connects again would leave a hole in the video
        while (ipcManager.getWebSocketClient()?.readyState !== WebSocket.OPEN) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        ipcManager.sendFromRendererProcess("save-video-file", {
            displayWindowId: displayWindowClient.getWindowId(),
            fileName: fileName,
            fileContents: fileContents,
            isFirstPart: isFirstPart,
            isLastPart: isLastPart,
        });
    }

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
