import { lazyHls } from "../../lazy/lazyLibraries";
import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { ChannelSeverity } from "../../../common/Epics";
import { AlarmOutlineStyle, BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { MediaRule } from "./MediaRule";
import { MediaSidebar } from "./MediaSidebar";
import { playHlsStream, retryDelay } from "./playHlsStream";
import { getCurrentTdlFolder } from "../BaseWidget/currentTdlFolder";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { toFileAddress } from "../../../common/filePath";
import { type_Media_tdl, defaultMediaTdl } from "../../../common/types/type_widget_tdl";

export class Media extends BaseWidget {

    _rules: BaseWidgetRules;

    /**
     * in Desktop mode, the `src` or `data` for image or pdf is from text["fileName"], it could be 
     * a relative/absolute/http file name, or a data uri
     * 
     * in Web mode, the `src` or `data` of a file on the server is from _base64Content, _oldFileName is the
     * name of the file that was requested last (hence the this.fileNameChanged())
     */
    private _base64Content: string = "";
    private _oldFileName: string = "";

    /** Set while the video of a camera (MJPEG) is shown. The argument is the address of a stream that has ended. */
    private _streamEndedListener: ((url: string) => void) | undefined = undefined;

    constructor(widgetTdl: type_Media_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);

        this._rules = new BaseWidgetRules(this, widgetTdl, MediaRule);
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();
        // the user can start a video and scroll a document, but a picture lets the mouse through
        const isPicture = this.getMediaType(this.getAllText()["fileName"]) === "image";
        this.setReadWriteType(isPicture ? "read" : "write");

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={this.getElementBodyRawStyle()}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
        const allText = this.getAllText();
        const whiteSpace = allText.wrapWord ? "normal" : "pre";
        const justifyContent = allText.horizontalAlign;
        const alignItems = allText.verticalAlign;
        const outline = this._getElementAreaRawOutlineStyle();
        const backgroundColor = this._getElementAreaRawBackgroundStyle();

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    position: "absolute",
                    overflow: "visible",
                    whiteSpace: whiteSpace,
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    outline: outline,
                    backgroundColor: backgroundColor,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                {this._ElementMedia()}
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementMedia = () => {
        const allText = this.getAllText();
        const fileName = allText["fileName"];

        // in web mode, fetch the file from the server
        React.useEffect(this.fetchMediaContent, [fileName]);

        const mediaType = this.getMediaType(fileName);

        if (mediaType === "image") {
            return <this._ElementImage></this._ElementImage>;
        } else if (g_widgets1.isEditing()) {
            // a mask for all types below in editing mode
            return <this._ElementEditing text={fileName}></this._ElementEditing>
        } else if (mediaType === "pdf") {
            return <this._ElementPdf></this._ElementPdf>;
        } else if (mediaType === "video-local-file") {
            return <this._ElementVideoLocalFile></this._ElementVideoLocalFile>;
        } else if (mediaType === "video-mjpeg") {
            return <this._ElementVideoMJPEG></this._ElementVideoMJPEG>;
        } else if (mediaType === "video-hls") {
            return <this._ElementVideoHLS></this._ElementVideoHLS>;
        } else if (mediaType === "video-rtsp") {
            return <this._ElementError></this._ElementError>;
        } else if (mediaType === "video-remote-stream") {
            return <this._ElementVideoRemoteStream></this._ElementVideoRemoteStream>;
        } else {
            return <this._ElementError></this._ElementError>
        }
    };

    _ElementImage = () => {
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const stretchToFit = allText["stretchToFit"];
        const width = allStyle["width"];
        const height = allStyle["height"];
        const opacity = allText["opacity"];
        const objectFit = stretchToFit ? "fill" : "contain";

        return (
            <img
                src={this.getMediaSource(allText["fileName"])}
                style={{
                    objectFit: objectFit,
                    opacity: opacity,
                }}
                alt="..."
                width={width}
                height={height}
            ></img>
        );
    };

    _ElementEditing = ({ text }: { text: string }) => {
        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    position: "absolute",
                    top: 0,
                    left: 0,
                    backgroundColor: "rgba(0,0,0,0)",
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                    textOverflow: "ellipsis",
                }}
            >
                {text}
            </div>
        )
    }

    _ElementPdf = () => {
        return (
            <object
                data={this.getMediaSource(this.getAllText()["fileName"])}
                type="application/pdf"
                width="100%"
                height="100%"
            >
                <p>Unable to display PDF file.</p>
            </object>
        );
    };

    /**
     * local video file
     * 
     * supports local .mp4, .ogg, .webm, .mp3, .mov
     * 
     *  not supported: .avi, .wmv
     */
    _ElementVideoLocalFile = () => {
        const src = toFileAddress(this.resolvePath(this.getAllText()["fileName"]));

        // the browser reads the source only once, so another file needs a new video element
        return (
            <video key={src} preload="none" width="100%" height="100%" controls>
                <source src={src} type="video/mp4"></source>
            </video>
        );
    };

    _ElementVideoRemoteStream = () => {
        return (
            <iframe
                width="100%"
                height="100%"
                src={this.getAllText()["fileName"]}
                style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                }}
            />

        )
    };

    // MJPEG video stream (Axis, Hikvision cameras)
    _ElementVideoMJPEG = () => {
        const allText = this.getAllText();
        const fileName = allText["fileName"];
        const pictureRef = React.useRef<HTMLImageElement>(null);
        const [streamState, setStreamState] = React.useState<"playing" | "ended" | "reconnecting">("playing");

        // Without this the browser goes on loading the stream after the picture is gone. It allows only 6 connections
        // to one server, then the next camera stays blank.
        React.useEffect(() => {
            const picture = pictureRef.current;
            return () => picture?.removeAttribute("src");
        }, []);

        // The last picture of a stream that has ended looks like a live one, so it is removed, and the stream is asked
        // for again. In web mode this works only for a camera that does not answer, nobody tells the end of a stream.
        React.useEffect(() => {
            let retryTimer: ReturnType<typeof setTimeout> | undefined = undefined;
            setStreamState("playing");
            this._streamEndedListener = (url) => {
                // the picture has the complete address, like the request
                if (pictureRef.current?.src !== url) {
                    return;
                }
                setStreamState("ended");
                clearTimeout(retryTimer);
                retryTimer = setTimeout(() => setStreamState("reconnecting"), retryDelay);
            };
            return () => {
                clearTimeout(retryTimer);
                this._streamEndedListener = undefined;
            };
        }, [fileName]);

        return (
            <img
                ref={pictureRef}
                src={streamState === "ended" ? undefined : fileName}
                onLoad={() => setStreamState("playing")}
                onError={(event) => this.handleVideoStreamEnded(event.currentTarget.src)}
                style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    outline: AlarmOutlineStyle[streamState === "playing" ? ChannelSeverity.NO_ALARM : ChannelSeverity.NOT_CONNECTED],
                }}
                alt="Video camera"
            />
        );
    };

    // HLS video stream
    _ElementVideoHLS = () => {
        const videoRef = React.useRef<HTMLVideoElement>(null);
        const allText = this.getAllText();
        const fileName = allText["fileName"];

        React.useEffect(() => {
            const video = videoRef.current;
            if (!video) {
                return undefined;
            }
            const { Hls } = lazyHls();
            if (Hls.isSupported()) {
                return playHlsStream(Hls, video, fileName);
            }
            if (video.canPlayType('application/vnd.apple.mpegurl')) {
                // Fallback for Safari
                video.src = fileName;
            }
            return undefined;
        }, [fileName]);

        return (
            <video
                ref={videoRef}
                controls
                width="100%"
                height="100%"
                style={{ width: '100%', height: '100%' }}
            />
        );
    };

    _ElementError = () => {
        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    backgroundColor: "red",
                }}
            >
                Error
            </div>
        )
    }

    // -------------------- helper functions ----------------

    getMediaType = (fileName: string): "image" | "pdf" | "video-local-file" | "video-remote-stream" | "video-mjpeg" | "video-rtsp" | "video-hls" | undefined => {
        const imageTypes = ["jpg", "jpeg", "bmp", "png", "gif", "svg", "webp"];
        const pdfTypes = ["pdf"];
        const localVideoFileTypes = ["mp4", "ogg", "webm", "mp3", "mov", "mkv"];

        /**
         * Extract MIME type from a data URI
         * Example: "data:image/png;base64,..." returns "image/png"
         */
        const getDataUriMimeType = (dataUri: string): string => {
            if (!GlobalMethods.isDataUri(dataUri)) {
                return "";
            }
            // Format: data:[<mediatype>][;base64],<data>
            const match = dataUri.match(/^data:([^;,]+)/);
            return match ? match[1] : "";
        };

        /**
         * Determine if a data URI is an image (png, jpg, svg, gif, webp, etc.)
         */
        const isImageDataUri = (dataUri: string): boolean => {
            const mimeType = getDataUriMimeType(dataUri);
            return mimeType.startsWith('image/');
        };

        const fileNameArray = fileName.split(".");
        const fileType = fileNameArray[fileNameArray.length - 1].toLowerCase();

        if (imageTypes.includes(fileType)) {
            return "image";
        } else if (isImageDataUri(fileName)) {
            return "image";
        } else if (pdfTypes.includes(fileType)) {
            return "pdf";
        } else if (localVideoFileTypes.includes(fileType)) {
            return "video-local-file";
        }

        // Remote streams
        if (fileName.substring(0, 4) === "http") {
            // MJPEG stream (camera stream)
            if (fileName.includes('.mjpeg') || fileName.includes('.mjpg') || fileName.includes(':8081')) {
                return "video-mjpeg";
            }
            // HLS stream
            else if (fileName.includes('.m3u8')) {
                return "video-hls";
            }
            // RTSP stream (would need conversion)
            else if (fileName.includes('rtsp://')) {
                return "video-rtsp";
            }
            // YouTube, Vimeo, etc.
            else if (fileName.includes('youtube') || fileName.includes('vimeo')) {
                return "video-remote-stream";
            }
            // fallback
            else {
                return "video-remote-stream";
            }
        } else if (fileName.substring(0, 5) === "rtsp:") {
            return "video-rtsp";
        }

        return undefined;
    };

    /** Full name of a file. A relative name starts at the folder of the display that contains this widget. */
    private resolvePath = (fileName: string): string => {
        const displayWindowFile = g_widgets1.getRoot().getDisplayWindowClient().getDisplayWindowFile();
        return displayWindowFile.resolvePath(fileName, getCurrentTdlFolder(this));
    };

    /**
     * Address of an image or pdf for the browser
     * 
     * the file name might be
     *  - data uri, data:xxx
     *  - relative path, ../abc.jpg
     *  - absolute path, /abc.jpg
     *  - http/https path, https://abc.org/abc.jpg
     */
    private getMediaSource = (fileName: string): string => {
        const mainProcessMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode();
        // the web browser cannot read the files of the server
        if (mainProcessMode === "web" && !GlobalMethods.isRemotePath(fileName) && !GlobalMethods.isDataUri(fileName)) {
            return this._base64Content;
        }
        return toFileAddress(this.resolvePath(fileName));
    };

    /**
     * Fetch image or pdf file content from server, the reply sets _base64Content
     * 
     * does nothing in desktop mode
     */
    fetchMediaContent = () => {
        const fileName = this.getAllText()["fileName"];
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();

        // in web mode, we proceed to fetch the file content only if the file name is changed, 
        // it will save quite some network traffic
        if (displayWindowClient.getMainProcessMode() !== "web" || !this.fileNameChanged()) {
            return;
        }
        this._oldFileName = fileName;

        const mediaType = this.getMediaType(fileName);
        const isServerFile = !GlobalMethods.isRemotePath(fileName) && !GlobalMethods.isDataUri(fileName);
        if (isServerFile && (mediaType === "image" || mediaType === "pdf")) {
            displayWindowClient.getIpcManager().sendFromRendererProcess("get-media-content", {
                fullFileName: this.resolvePath(fileName),
                widgetKey: this.getWidgetKey(),
                displayWindowId: displayWindowClient.getWindowId(),
            });
        }
    };

    fileNameChanged = () => {
        return this._oldFileName !== this.getAllText()["fileName"];
    }

    setBase64Content = (newContent: string) => {
        this._base64Content = newContent;
    }

    /** Invoked when the stream of a camera has ended, or when there is no stream at its address. */
    handleVideoStreamEnded = (url: string) => {
        this._streamEndedListener?.(url);
    };

    handleSelectAFile = (_options: Record<string, any>, fileName: string) => {
        this.getSidebar()?.updateFromWidget(undefined, "select-a-file", fileName);
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Media_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultMediaTdl.type);
        return structuredClone({
            ...defaultMediaTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Media.generateDefaultTdl;

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new MediaSidebar(this);
        }
    };
}
