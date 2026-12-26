import { getParentFolder, isAbsoluteFilePath } from "../../../common/filePath";

/** The main process puts the home folder of the user in its place. */
const HOME_FOLDER = "$HOME";

type type_startFolderSource = {
    getTdlFileName: () => string;
    getProfileEntry: (category: string, entry: string) => unknown;
};

const findAbsolutePath = (paths: unknown): string | undefined => {
    return Array.isArray(paths) ? paths.find(item => typeof item === "string" && isAbsoluteFilePath(item)) : undefined;
};

/**
 * The folder that a File Browser shows when no folder was given. In this order: <br>
 *
 * (1) the folder of the present display <br>
 *
 * (2) the folder of the first default display with an absolute path <br>
 *
 * (3) the first absolute default search path <br>
 *
 * (4) the home folder
 */
export const findStartFolder = (source: type_startFolderSource): string => {
    const tdlFileName = source.getTdlFileName();
    if (isAbsoluteFilePath(tdlFileName)) {
        return getParentFolder(tdlFileName);
    }
    const defaultTdlFile = findAbsolutePath(source.getProfileEntry("EPICS Custom Environment", "Default TDL Files"));
    if (defaultTdlFile !== undefined) {
        return getParentFolder(defaultTdlFile);
    }
    return findAbsolutePath(source.getProfileEntry("EPICS Custom Environment", "Default Search Paths")) ?? HOME_FOLDER;
};
