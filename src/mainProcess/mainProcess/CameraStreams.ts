import { session } from "electron";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import type { MainProcess } from "./MainProcess";

/** An MJPEG stream is a picture for the browser. */
const filter: Electron.WebRequestFilter = { urls: ["http://*/*", "https://*/*"], types: ["image"] };

/** The errors when the page itself has given up a request, for example because the display was closed */
const pageErrors = ["net::ERR_ABORTED", "net::ERR_FAILED"];

const isMjpegStream = (headers: Record<string, string[]> | undefined): boolean =>
    Object.entries(headers ?? {}).some(([name, values]) =>
        name.toLowerCase() === "content-type" && values[0]?.trim().toLowerCase().startsWith("multipart/x-mixed-replace"));

/**
 * Tells the display windows when the MJPEG stream of a camera has ended. A page cannot notice that, it goes on showing
 * the last picture. In web mode there is nothing to do, the pages are in the browsers of the visitors.
 *
 * Electron keeps only the last listener for each of these events.
 */
export class CameraStreams {
    private readonly _mainProcess: MainProcess;
    // the address that the page has asked for, by the ID of a request that was redirected
    private readonly _redirectedUrls: Map<number, string> = new Map();

    constructor(mainProcess: MainProcess) {
        this._mainProcess = mainProcess;
    }

    /** The app must be ready. */
    startToListen = () => {
        const { webRequest } = session.defaultSession;

        // otherwise the browser shows the end of the old stream again when the page asks for the same address
        webRequest.onHeadersReceived(filter, ({ responseHeaders }, callback) => {
            callback(isMjpegStream(responseHeaders) ? { responseHeaders: { ...responseHeaders, "Cache-Control": ["no-store"] } } : {});
        });

        webRequest.onBeforeRedirect(filter, ({ id, url }) => {
            if (!this._redirectedUrls.has(id)) {
                this._redirectedUrls.set(id, url);
            }
        });

        webRequest.onCompleted(filter, (details) => {
            const url = this.takeRequestedUrl(details);
            if (isMjpegStream(details.responseHeaders)) {
                this.sendStreamEnded(details.webContentsId, url);
            }
        });

        webRequest.onErrorOccurred(filter, (details) => {
            const url = this.takeRequestedUrl(details);
            // it is not known here if this was a stream, the window knows the addresses of its cameras
            if (!pageErrors.includes(details.error)) {
                this.sendStreamEnded(details.webContentsId, url);
            }
        });
    };

    private takeRequestedUrl = ({ id, url }: { id: number, url: string }): string => {
        const requestedUrl = this._redirectedUrls.get(id) ?? url;
        this._redirectedUrls.delete(id);
        return requestedUrl;
    };

    private sendStreamEnded = (webContentsId: number | undefined, url: string) => {
        for (const windowAgent of Object.values(this._mainProcess.getWindowAgentsManager().getAgents())) {
            const browserWindow = windowAgent.getBrowserWindow();
            if (windowAgent instanceof DisplayWindowAgent && browserWindow?.isDestroyed() === false && browserWindow.webContents.id === webContentsId) {
                windowAgent.sendFromMainProcess("video-stream-ended", { url: url });
            }
        }
    };
}
