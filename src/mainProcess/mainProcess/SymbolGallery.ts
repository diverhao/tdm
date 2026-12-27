import * as fs from "fs";
import path from "path";
import { IpcDispWinToMainProc } from "../../common/types/IpcEventArgType";
import { Log } from "../../common/Log";
import { getMimeType } from "../global/GlobalMethods";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import type { MainProcess } from "./MainProcess";

/**
 * { folder name: { image file name: data URI } }
 */
export type type_symbolGalleryData = Record<string, Record<string, string>>;

const imageExtensions = new Set([".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);
const maxImageSizeBytes = 50 * 1024;
const maxImagesPerFolder = 300;
// files that are too large or cannot be read do not count as images, but the search ends after this many files
const maxFilesPerFolder = 3000;
// how many files are read at the same time, the threads for file access are shared with the rest of TDM
const maxParallelReads = 4;

/**
 * Read an image as base64 data URI for reliable <img src> compatibility.
 * 
 * @returns undefined if it is not a readable image file with a proper size, e.g. a folder or a broken link
 */
const readImage = async (filePath: string): Promise<string | undefined> => {
    try {
        const stats = await fs.promises.stat(filePath);
        if (!stats.isFile()) {
            return undefined;
        }
        if (stats.size > maxImageSizeBytes) {
            Log.warn(`Skipping large image file: ${filePath} (${Math.round(stats.size / 1024)} KB)`);
            return undefined;
        }
        const image = await fs.promises.readFile(filePath);
        const mimeType = getMimeType(path.extname(filePath).toLowerCase().slice(1));
        return `data:${mimeType};base64,${image.toString("base64")}`;
    } catch (e) {
        Log.error(`Failed to read image file: ${filePath}`, e);
        return undefined;
    }
};

/**
 * Read the images that are directly in this folder, without the subfolders.
 */
const scanFolder = async (folderPath: string): Promise<Record<string, string>> => {
    const fileNames = (await fs.promises.readdir(folderPath))
        .filter((fileName) => imageExtensions.has(path.extname(fileName).toLowerCase()))
        .slice(0, maxFilesPerFolder);

    const images: [string, string][] = [];
    for (let ii = 0; ii < fileNames.length && images.length < maxImagesPerFolder; ii += maxParallelReads) {
        const batch = fileNames.slice(ii, ii + maxParallelReads);
        const dataUris = await Promise.all(batch.map((fileName) => readImage(path.join(folderPath, fileName))));
        dataUris.forEach((dataUri, index) => {
            if (dataUri !== undefined) {
                images.push([batch[index], dataUri]);
            }
        });
    }
    return Object.fromEntries(images.slice(0, maxImagesPerFolder));
};

/**
 * Scan symbol gallery folders and read all image files.
 * 
 * @param folderPaths folders that are scanned directly for image files
 * @param galleryFolder its immediate subfolders are scanned for image files
 * @returns the images grouped by folder name, folders with the same name share one group
 * 
 * @example
 * // If folderPaths = ["/custom/icons", "/custom/symbols"]
 * // and galleryFolder = "/builtin" with subfolders ["shapes", "connectors"]
 * // Returns:
 * // {
 * //   "icons": { 
 * //     "circle.svg": "data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0i...",
 * //     "square.png": "data:image/png;base64,iVBORw0KG..."
 * //   },
 * //   "symbols": { ... },
 * //   "shapes": { ... },
 * //   "connectors": { ... }
 * // }
 */
export const scanSymbolGallery = async (folderPaths: string[], galleryFolder: string): Promise<type_symbolGalleryData> => {
    const result: type_symbolGalleryData = {};
    const allFolderPaths = [...folderPaths];

    try {
        for (const subfolder of await fs.promises.readdir(galleryFolder)) {
            allFolderPaths.push(path.join(galleryFolder, subfolder));
        }
    } catch (e) {
        Log.error(`Failed to read gallery folder: ${galleryFolder}`, e);
    }

    for (const folderPath of allFolderPaths) {
        try {
            if (!(await fs.promises.stat(folderPath)).isDirectory()) {
                continue;
            }
            const folderName = path.basename(folderPath);
            result[folderName] = { ...result[folderName], ...await scanFolder(folderPath) };
        } catch (e) {
            Log.warn(`Failed to scan symbol folder: ${folderPath}`, e);
        }
    }

    return result;
};

export class SymbolGallery {
    private readonly _mainProcess: MainProcess;
    private _galleryData: type_symbolGalleryData = {};
    // the scan in progress, it is shared by all windows that ask for the gallery
    private _pendingScan: Promise<type_symbolGalleryData> | undefined = undefined;

    constructor(mainProcess: MainProcess) {
        this._mainProcess = mainProcess;
    }

    getMainProcess = () => {
        return this._mainProcess;
    };

    getData = () => {
        return this._galleryData;
    };

    setData = (newData: type_symbolGalleryData) => {
        this._galleryData = newData;
    };

    refreshData = (): Promise<type_symbolGalleryData> => {
        if (this._pendingScan !== undefined) {
            return this._pendingScan;
        }

        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();

        let customFolders: string[] = [];
        if (selectedProfile !== undefined) {
            const symbolLibrarySetting = selectedProfile.getEntry("EPICS Custom Environment", "Symbol Library");
            if (Array.isArray(symbolLibrarySetting)) {
                customFolders = symbolLibrarySetting;
            }
        }

        const builtInGalleryFolder = path.join(__dirname, "../../common/resources/symbolGallery");
        this._pendingScan = scanSymbolGallery(customFolders, builtInGalleryFolder).then((galleryData) => {
            this.setData(galleryData);
            return galleryData;
        }).finally(() => {
            this._pendingScan = undefined;
        });
        return this._pendingScan;
    };

    getDataWithRefresh = async (update: boolean = false): Promise<type_symbolGalleryData> => {
        if (update === true || Object.keys(this.getData()).length === 0) {
            return this.refreshData();
        }

        return this.getData();
    };

    handleGetSymbolGallery = async (options: IpcDispWinToMainProc["get-symbol-gallery"]) => {
        const { page, update, displayWindowId, widgetKey } = options;
        const galleryData = await this.getDataWithRefresh(update === true);
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);

        if (displayWindowAgent instanceof DisplayWindowAgent) {
            const pageNames = Object.keys(galleryData);
            const pageName = pageNames[page];
            let pageImages: Record<string, string> = {};
            if (typeof pageName === "string") {
                pageImages = galleryData[pageName];
            }

            displayWindowAgent.sendFromMainProcess("get-symbol-gallery-reply", {
                displayWindowId: displayWindowId,
                widgetKey: widgetKey,
                pageNames: pageNames,
                page: page,
                pageImages: pageImages,
            });
        }
    };
}
