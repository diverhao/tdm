import { app } from "electron";
import * as fs from "fs";
import * as os from "os";
import path from "path";
import { Log } from "../../common/Log";
import { type_about_info } from "../../common/types/IpcEventArgType";

/**
 * @packageDocumentation
 * 
 * This file contains the global methods used in the main process of the TDM application.
 * It should only be imported by files in the main process as it uses some node.js specific modules such as `fs` and `os`.
 * It cannot be imported by files in the renderer process.
 */

/**
 * Generate the "About" information for the application.
 * This includes authors, organizations, versions of Electron, TDM, OS, license, Chromium, Node.js, V8, and build date.
 * 
 * @returns An object containing the "About" information.
 */
export const generateAboutInfo = (): type_about_info => {
    const authors = ["Hao Hao (haoh@ornl.gov)", "Bixiao Zhao (zhao.bixiao@gmail.com)"];
    const organizations = ["Oak Ridge National Laboratory", "Knox County Schools"];
    // "process" is a electron.js specfic function
    const electronVersion = [process.versions.electron];
    const tdmVersion = [app.getVersion()];
    const osVersion = [os.version()];
    const license = ["MIT"];
    const chromeVersion = [process.versions.chrome];
    const nodeVersion = [process.versions.node];
    const v8Version = [process.versions.v8];

    let buildDate = "N/A";
    try {
        buildDate = fs.readFileSync(path.join(app.getAppPath(), "dist", "build-date.txt"), "utf8").trim();
    } catch (e) {
        Log.error("Failed to read build date.");
    }

    return {
        "Authors": authors,
        "Organizations": organizations,
        "Electron": electronVersion,
        "Version": tdmVersion,
        "Operating System": osVersion,
        "License": license,
        "Chromium": chromeVersion,
        "Node.js": nodeVersion,
        "V8": v8Version,
        "Build Date": [buildDate],
    }
}

/**
 * Get the current date and time as a formatted string.
 *
 * @param useAsFileName - Whether to format the date for use in a file name.
 * 
 * @returns The formatted date and time string. If `useAsFileName` is true, the format is `YYYY-MM-DD_HH-MM-SS_mmm`.
 *          Otherwise, the format is `YYYY-MM-DD-HH:MM:SS.mmm`.
 */
export const getCurrentDateTimeStr = (useAsFileName: boolean = false) => {
    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    const milliseconds = String(now.getMilliseconds()).padStart(3, '0');

    // note: : is not allowed as a file name
    if (useAsFileName === true) {
        return `${year}-${month}-${day}_${hours}-${minutes}-${seconds}_${milliseconds}`;
    } else {
        return `${year}-${month}-${day}-${hours}:${minutes}:${seconds}.${milliseconds}`;
    }
}

/**
 * Map file extension to MIME type
 */
export const getMimeType = (ext: string): string => {
    const mimeMap: Record<string, string> = {
        // Images
        'png': 'image/png',
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'gif': 'image/gif',
        'webp': 'image/webp',
        'bmp': 'image/bmp',
        'svg': 'image/svg+xml',
        // PDF
        'pdf': 'application/pdf',
        // Video
        'mp4': 'video/mp4',
        'webm': 'video/webm',
        'ogg': 'video/ogg',
        'mov': 'video/quicktime',
    };
    return mimeMap[ext] || "";
};

/**
 * Convert file to data URI with validation and error handling
 * Supports: images (PNG, JPG, SVG, GIF, WebP, BMP), PDF
 * 
 * @param filePath - Absolute path to the file
 * @param maxSizeKb - Maximum file size in kilobytes (default: 50 KB for images, 10 MB for PDF)
 * @returns Data URI string (e.g., "data:image/png;base64,...") or empty string if error, e.g. if the file does not exist
 *
 * @example
 * const uri = await fileToDataUri("/path/to/image.png");
 * // Returns: "data:image/png;base64,iVBORw0KGgo..."
 */
export const fileToDataUri = async (filePath: string, maxSizeKb?: number): Promise<string> => {
    try {
        const fileStats = await fs.promises.stat(filePath);
        const fileSizeKb = fileStats.size / 1024;

        // Determine max size based on file type
        const ext = path.extname(filePath).toLowerCase().slice(1);
        const isPdf = ext === 'pdf';
        const defaultMaxSize = isPdf ? 10 * 1024 : 50; // 10 MB for PDF, 50 KB for images
        const limit = maxSizeKb ?? defaultMaxSize;

        if (fileSizeKb > limit) {
            Log.warn(`File too large: ${filePath} (${Math.round(fileSizeKb)} KB, limit: ${limit} KB)`);
            return "";
        }

        const mimeType = getMimeType(ext);
        if (!mimeType) {
            Log.warn(`Unsupported file type: ${ext}`);
            return "";
        }

        const fileBuffer = await fs.promises.readFile(filePath);
        const base64String = fileBuffer.toString('base64');
        const dataUri = `data:${mimeType};base64,${base64String}`;
        Log.debug(`Converted file to data URI: ${filePath} (${Math.round(fileSizeKb)} KB, ${mimeType})`);
        return dataUri;

    } catch (error) {
        Log.error(`Error converting file to data URI: ${filePath}`, error);
        return "";
    }
};
