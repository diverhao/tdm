import path from "path";
import { isRemotePath } from "./GlobalMethods";

// The windows and the web pages have only the "path" functions for names with "/". The functions
// here also take the file names of a Windows computer. The name itself tells which kind it is.

/** The drive or the network share at the start of an absolute Windows path. */
const WINDOWS_ROOT = /^(?:[A-Za-z]:(?=[\\/])|\\\\[^\\/]+[\\/]+[^\\/]+)/;

const isWindowsPath = (filePath: string): boolean => WINDOWS_ROOT.test(filePath);

function normalizeWindowsPath(filePath: string): string {
    const root = WINDOWS_ROOT.exec(filePath)?.[0] ?? "";
    const names: string[] = [];
    for (const name of filePath.slice(root.length).split(/[\\/]+/)) {
        if (name === "..") names.pop();
        else if (name !== "" && name !== ".") names.push(name);
    }
    return `${root}\\${names.join("\\")}`;
}

export function isAbsoluteFilePath(filePath: string): boolean {
    return filePath.startsWith("/") || isWindowsPath(filePath);
}

/** The folder that contains a file or a folder. The top folder is its own parent. */
export function getParentFolder(filePath: string): string {
    return isWindowsPath(filePath) ? normalizeWindowsPath(`${filePath}\\..`) : path.posix.dirname(filePath);
}

/** The name of a file without its folder. */
export function getLeafName(filePath: string): string {
    return isWindowsPath(filePath) ? filePath.split(/[\\/]/).pop() ?? "" : path.posix.basename(filePath);
}

/**
 * The full name of a file or a folder, given by its name in, or its relative path from, `folder`.
 *
 * The folder can also be on a web server. Then a name with a "/" at the start belongs to the top folder of this server.
 */
export function joinFilePath(folder: string, name: string): string {
    if (isRemotePath(folder)) {
        return name.startsWith("/") ? `${new URL(folder).origin}${name}` : `${folder}/${name}`;
    }
    return isWindowsPath(folder) ? normalizeWindowsPath(`${folder}\\${name}`) : path.posix.join(folder, name);
}

/**
 * The address of a file for the browser. A "#" or a "?" in the name would end the name there.
 *
 * The names in a display may be written like an address: "%20" is a space, and only a "%" without two digits is a "%".
 * The browser takes a "\" for a "/", so the names in a display from a Windows computer work on Linux and macOS, too.
 */
export function toFileAddress(filePath: string): string {
    if (!isAbsoluteFilePath(filePath)) {
        return filePath;
    }
    const address = filePath.replace(/[#?]|%(?![0-9a-f]{2})/gi, encodeURIComponent);
    if (!isWindowsPath(filePath)) {
        return address;
    }
    // "\\server\share\a.png" or "C:\a.png", where "C:" alone would be the scheme of an address
    return (filePath.startsWith("\\\\") ? "file:" : "file:///") + address.replace(/\\/g, "/");
}
