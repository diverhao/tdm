const WINDOWS_PATH = /^([A-Za-z]:[\\/]|\\\\)/;

/** The folder names of an absolute path, with `.` and `..` resolved. `undefined` for a blank or relative path. */
function resolveSegments(absolutePath: string): string[] | undefined {
    const isWindowsPath = WINDOWS_PATH.test(absolutePath);
    if (!isWindowsPath && !absolutePath.startsWith("/")) return undefined;

    const segments: string[] = [];
    for (const segment of absolutePath.split(isWindowsPath ? /[\\/]/ : "/")) {
        if (segment === "..") segments.pop();
        // Windows does not distinguish upper and lower case in file names
        else if (segment !== "" && segment !== ".") segments.push(isWindowsPath ? segment.toLowerCase() : segment);
    }
    return segments;
}

/**
 * Whether `target` is `folder` itself or lies below it. A blank or relative folder contains nothing.
 *
 * Only the names are compared, links are not followed. Give it the real paths if it matters where the files are.
 */
export function isPathInside(folder: string, target: string): boolean {
    const folderSegments = resolveSegments(folder);
    const targetSegments = resolveSegments(target);
    return folderSegments !== undefined && targetSegments !== undefined
        && folderSegments.length <= targetSegments.length
        && folderSegments.every((segment, index) => segment === targetSegments[index]);
}
