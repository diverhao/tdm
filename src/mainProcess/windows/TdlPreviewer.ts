import { type_tdl } from "../../common/GlobalVariables";
import { Log } from "../../common/Log";
import { FileReader } from "../file/FileReader";
import { withTimeLimit } from "../global/withTimeLimit";
import { DisplayWindowAgent } from "./DisplayWindow/DisplayWindowAgent";
import type { WindowAgentsManager } from "./WindowAgentsManager";

/** The File Browser widget that asks for the picture, and the file selected in it. */
export type type_previewRequest = {
    displayWindowId: string,
    widgetKey: string,
    tdlFileName: string,
};

/** For each step. A disk or the preview window may hang, and the following requests must not wait for it forever. */
const TIME_LIMIT_MS = 10000;
const MAX_IMAGE_SIZE = 800;

/**
 * Takes the pictures of the displays selected in the File Browsers.
 *
 * All File Browsers share one hidden preview window, so the pictures are taken one after the other.
 * When the user moves on quickly, only the newest selection of each File Browser is worth a picture.
 */
export class TdlPreviewer {
    private readonly _windowAgentsManager: WindowAgentsManager;
    private readonly _waitingRequests = new Map<string, type_previewRequest>();
    private _isRunning = false;

    constructor(windowAgentsManager: WindowAgentsManager) {
        this._windowAgentsManager = windowAgentsManager;
    }

    requestPreview = async (request: type_previewRequest): Promise<void> => {
        this._waitingRequests.set(this.getRequesterKey(request), request);
        if (this._isRunning) {
            return;
        }
        this._isRunning = true;
        try {
            for (let next = this.takeNextRequest(); next !== undefined; next = this.takeNextRequest()) {
                await this.answerRequest(next);
            }
        } finally {
            this._isRunning = false;
        }
    };

    private getRequesterKey = ({ displayWindowId, widgetKey }: type_previewRequest) => {
        return `${displayWindowId} ${widgetKey}`;
    };

    private takeNextRequest = (): type_previewRequest | undefined => {
        for (const [key, request] of this._waitingRequests) {
            this._waitingRequests.delete(key);
            return request;
        }
        return undefined;
    };

    private answerRequest = async (request: type_previewRequest): Promise<void> => {
        const { displayWindowId, widgetKey, tdlFileName } = request;
        const getRequester = () => {
            const windowAgent = this._windowAgentsManager.getAgent(displayWindowId);
            return windowAgent instanceof DisplayWindowAgent ? windowAgent : undefined;
        };
        if (getRequester() === undefined) {
            // it was closed while the request was waiting
            return;
        }
        try {
            const image = await this.takePicture(tdlFileName);
            if (!this._waitingRequests.has(this.getRequesterKey(request))) {
                getRequester()?.sendFromMainProcess("fetch-thumbnail-reply", { widgetKey, tdlFileName, image });
            }
        } catch (e) {
            Log.error(`Cannot take a picture of ${tdlFileName}`, e);
            // the user has already selected another file
            if (!this._waitingRequests.has(this.getRequesterKey(request))) {
                getRequester()?.showError([`Failed to open file ${tdlFileName}`], [`${e}`]);
            }
        }
    };

    /** @returns the picture as a data URI */
    private takePicture = async (tdlFileName: string): Promise<string> => {
        const selectedProfile = this._windowAgentsManager.getMainProcess().getProfiles().getSelectedProfile();
        const tdlFileResult = await withTimeLimit(FileReader.readTdlFile(tdlFileName, selectedProfile), TIME_LIMIT_MS, "Reading the file");
        if (tdlFileResult === undefined) {
            throw new Error("The file was not found, or it is not a display file.");
        }

        try {
            return await this.takePictureInPreviewWindow(tdlFileName, tdlFileResult["tdl"]);
        } catch (e) {
            // the window may hang for ever, the next request gets a new one
            this._windowAgentsManager.previewDisplayWindowAgent?.getDisplayWindowLifeCycleManager().destroyBrowserWindow();
            throw e;
        }
    };

    private takePictureInPreviewWindow = async (tdlFileName: string, tdl: type_tdl): Promise<string> => {
        const previewAgent = await withTimeLimit(this._windowAgentsManager.createPreviewDisplayWindow(), TIME_LIMIT_MS, "The preview window");
        if (previewAgent === undefined) {
            throw new Error("The hidden preview display is not ready.");
        }
        previewAgent.setTdl(tdl);
        previewAgent.setTdlFileName(tdlFileName);
        previewAgent.setInitialMode("editing");
        previewAgent.setEditable(false);
        previewAgent.setMacros([]);

        const isRendered = await withTimeLimit(previewAgent.getDisplayWindowLifeCycleManager().updateTdl(), TIME_LIMIT_MS, "The preview");
        if (!isRendered) {
            throw new Error("The hidden preview display was closed.");
        }

        const image = await withTimeLimit(previewAgent.getDisplayWindowUtilities().captureImage(MAX_IMAGE_SIZE), TIME_LIMIT_MS, "The picture");
        if (image === undefined) {
            throw new Error("The hidden preview display cannot be captured.");
        }
        return image;
    };
}
