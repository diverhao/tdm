import path from "path";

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

/** The full name of a file or a folder, given by its name in, or its relative path from, `folder`. */
export function joinFilePath(folder: string, name: string): string {
    return isWindowsPath(folder) ? normalizeWindowsPath(`${folder}\\${name}`) : path.posix.join(folder, name);
}

/** The address of a file for the browser. A "#" or a "?" in the name would end the name there. */
export function toFileAddress(filePath: string): string {
    return isAbsoluteFilePath(filePath) ? filePath.replace(/[#?]/g, encodeURIComponent) : filePath;
}
