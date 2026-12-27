import { isRemotePath } from "../GlobalMethods";

/**
 * File categories supported by the application's open and save operations.
 * Each value corresponds to an entry in `fileDialogOptionsByType`.
 */
export type type_fileType = "tdl" | "db" | "data-viewer" | "text" | "media" | "script" | "file-converter" | "picture" | "web-page";

export const isOfFileType = (value: unknown): value is type_fileType => typeof value === "string" && Object.hasOwn(fileDialogOptionsByType, value);

const FOREIGN_DISPLAY_EXTENSION = /\.(bob|plt|edl|stp)$/i;

/**
 * Whether the name is that of a Phoebus, EDM or StripTool file. TDM converts these files when it reads
 * them and cannot write them, so a display that came from one must not be saved under its name.
 */
export const isForeignDisplayFile = (fileName: string) => FOREIGN_DISPLAY_EXTENSION.test(fileName);

/** Whether a display needs another name before it can be saved: it has none, it came from a converted file or from a web server. */
export const needsNewFileName = (fileName: string) => fileName.trim() === "" || isForeignDisplayFile(fileName) || isRemotePath(fileName);

/** The same name with the extension of a TDL file. Other names are returned as they are. */
export const replaceForeignDisplayExtension = (fileName: string) => fileName.replace(FOREIGN_DISPLAY_EXTENSION, ".tdl");

/**
 * Maps each supported file type to its Electron open/save dialog settings.
 * Each entry contains:
 *
 * - `filters`: file-extension filters shown in the dialog.
 * - `defaultExtension`: the preferred extension for the file type.
 * - `defaultFileName`: the suggested file name when saving.
 * - `displayText`: the title shown in the open dialog.
 */
export const fileDialogOptionsByType: Record<type_fileType, { filters: { name: string, extensions: string[] }[], defaultFileName: string, defaultExtension: string, displayText: string }> = {
    "tdl": {
        filters: [{ name: "tdl", extensions: ["tdl", "json", "bob", "plt", "edl", "stp"] }],
        defaultFileName: "untitled.tdl",
        defaultExtension: ".tdl",
        displayText: "Open TDL file", // open-dialog title
    },
    "db": {
        filters: [{ name: "db", extensions: ["db", "template"] }],
        defaultFileName: "untitled.db",
        defaultExtension: ".db",
        displayText: "Open DB file",
    },
    "media": {
        filters: [{ name: "media", extensions: ["jpg", "jpeg", "png", "gif", "svg", "bmp", "webp", "pdf", "mp4", "ogg", "webm", "mp3", "mov", "mkv"] }],
        defaultFileName: "data.jpg",
        defaultExtension: ".jpg",
        displayText: "Open media file",
    },
    "script": {
        filters: [{ name: "script", extensions: ["py", "js"] }],
        defaultFileName: "data.py",
        defaultExtension: ".py",
        displayText: "Open script file",
    },
    "file-converter": {
        filters: [{ name: "display", extensions: ["edl", "bob", "plt", "stp"] }],
        defaultFileName: "data.edl",
        defaultExtension: ".edl",
        displayText: "Open file converter file",
    },
    "data-viewer": {
        filters: [{ name: "json", extensions: ["json"] }],
        defaultFileName: "data.json",
        defaultExtension: ".json",
        displayText: "Open JSON file",
    },
    "picture": {
        filters: [{ name: "picture", extensions: ["jpg", "jpeg", "png", "gif", "svg", "bmp", "webp"] }],
        defaultFileName: "data.jpg",
        defaultExtension: ".jpg",
        displayText: "Open picture file",
    },
    "web-page": {
        filters: [{ name: "web page", extensions: ["html", "htm"] }],
        defaultFileName: "untitled.html",
        defaultExtension: ".html",
        displayText: "Open web page",
    },
    "text": {
        filters: [
            { name: "text", extensions: ["txt"] },
            { name: "all", extensions: ["*"] },
        ],
        defaultFileName: "untitled.txt",
        defaultExtension: ".txt",
        displayText: "Open text file"
    },
};
