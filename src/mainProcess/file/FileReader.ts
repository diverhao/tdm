import * as fs from "fs";
import path from "path";
import { Profile } from "../profile/Profile";
import { BobPropertyConverter } from "./BobPropertyConverter";
import { DbParser } from "./DbParser";
import { EdlConverter } from "./EdlConverter";
import { readRemoteText } from "./readRemoteText";
import { expandSearchPath, isFileAllowed, requireFileAccess } from "./fileAccess";
import { isRemotePath } from "../../common/GlobalMethods";
import { isAbsoluteFilePath, joinFilePath } from "../../common/filePath";
import { Log } from "../../common/Log";
import { StpConverter } from "./StpConverter";
import { type_tdl } from "../../common/GlobalVariables";
import { isForeignDisplayFile, replaceForeignDisplayExtension } from "../../common/types/type_Files";
import { defaultCanvasTdl, type_macros_tdl } from "../../common/types/type_widget_tdl";

/** What the File Converter tells about one file */
export type type_conversionReport = {
    type: "one-file-conversion-started" | "one-file-conversion-finished",
    srcFileName: string,
    destFileName: string,
    status: "converting" | "success" | "failed",
    timeDurationMs?: number,
    /** why it has failed */
    reason?: string,
    /** what is not in the new file because TDM does not have it */
    missingParts?: string[],
};

type type_reportConversion = (message: type_conversionReport) => void;

/**
 * Finds, reads and converts the files of displays and databases.
 *
 * The files are read asynchronously: a network disk may need long for its answer, or never give one, and the main
 * process must go on delivering the values of the PVs to the windows.
 */
export class FileReader {
    // ------------------------- text and JSON files ------------------------------

    /**
     * Read a text file from the local disk or, for a http(s) address, from the network.
     */
    private static readText = async (filePath: string): Promise<string> => {
        return isRemotePath(filePath) ? readRemoteText(filePath) : fs.promises.readFile(filePath, "utf-8");
    };

    static parseJSON = (filePath: string, text: string): Record<string, any> => {
        try {
            // some editors on Windows write a byte order mark
            return JSON.parse(text.startsWith("\uFEFF") ? text.slice(1) : text);
        } catch (e) {
            throw new Error(`${filePath} is not a valid JSON file: ${e instanceof Error ? e.message : e}`);
        }
    };

    /**
     * Read a JSON file from the local disk or, for a http(s) address, from the network.
     *
     * @throws when the file cannot be read or is not JSON. The message has the file name and the reason.
     */
    static readJSON = async (filePath: string): Promise<Record<string, any>> => {
        return this.parseJSON(filePath, await this.readText(filePath));
    };

    /**
     * Read a JSON file from the local disk.
     *
     * @throws when the file cannot be read or is not JSON. The message has the file name and the reason.
     */
    static readJSONsync = (filePath: string): Record<string, any> => {
        return this.parseJSON(filePath, fs.readFileSync(filePath, "utf-8"));
    };

    /**
     * @param rootName the outermost element that the file must have
     */
    private static readXml = async (fullFileName: string, rootName: string): Promise<Record<string, any>> => {
        this.requireLocalFile(fullFileName);
        // only .bob and .plt files need the parser, so it is not loaded at start
        const { Parser } = await import("xml2js");
        const content = await fs.promises.readFile(fullFileName);
        const encoding = /^<\?xml[^>]*\sencoding=["']([\w-]+)["']/.exec(content.toString("latin1", 0, 200))?.[1] ?? "utf-8";
        const json = await new Parser().parseStringPromise(new TextDecoder(encoding).decode(content));
        // it is null for an empty file
        if (json?.[rootName] === undefined) {
            throw new Error(`There is no <${rootName}> in this file.`);
        }
        return json;
    };

    // ------------------------- file names ------------------------------

    /** @returns the extension in lower case and without the dot, for example "tdl". A web address can have a query after it. */
    static tdlFileType = (tdlFileName: string): string => {
        const fileName = isRemotePath(tdlFileName) ? tdlFileName.replace(/[?#].*$/, "") : tdlFileName;
        return path.extname(fileName).slice(1).toLowerCase();
    };

    /**
     * Some file types can only be read from the local disk.
     *
     * @throws when the file is at a web address
     */
    static requireLocalFile = (fullFileName: string) => {
        if (isRemotePath(fullFileName)) {
            throw new Error(`Cannot open ${fullFileName}: .${this.tdlFileType(fullFileName)} files are not supported at a web address`);
        }
    };

    private static isExisting = async (fileName: string): Promise<boolean> => {
        return fs.promises.access(fileName).then(() => true, () => false);
    };

    /**
     * Windows takes "/" for "\", and "c:" for "C:". With one spelling a display that is open already is found again, and
     * "//server/share" stays a network share when the names in the display are added to it, see filePath.ts.
     */
    private static getNativeName = (fullFileName: string): string => {
        return process.platform !== "win32" ? fullFileName
            : path.win32.normalize(fullFileName).replace(/^[a-z]:/, (drive) => drive.toUpperCase());
    };

    /**
     * Obtain the complete name of a display or database file.
     *
     * A web address stays as it is. Any other name belongs to `currentTdlFolder` if this is a web address. Otherwise an
     * absolute path means only this file, and a relative one is searched in `currentTdlFolder` first, then in the search
     * paths of the profile.
     *
     * @returns undefined if the file is not found
     */
    static resolveTdlFileName = async (tdlFileName: string, profile?: Profile, currentTdlFolder?: string): Promise<string | undefined> => {
        // web location
        if (isRemotePath(tdlFileName)) {
            return tdlFileName;
        }
        if (currentTdlFolder !== undefined && isRemotePath(currentTdlFolder)) {
            return joinFilePath(currentTdlFolder, tdlFileName);
        }

        // local location
        if (isAbsoluteFilePath(tdlFileName)) {
            if (await this.isExisting(tdlFileName)) {
                return this.getNativeName(tdlFileName);
            }
            Log.error("Cannot find tdl file", tdlFileName);
            return undefined;
        }

        const searchFolders = this.getSearchFolders(profile, currentTdlFolder);
        for (const searchFolder of searchFolders) {
            const fullPath = path.join(searchFolder, tdlFileName);
            if (await this.isExisting(fullPath)) {
                return this.getNativeName(fullPath);
            }
        }
        Log.error("Cannot find tdl file", tdlFileName, "from", searchFolders);
        return undefined;
    };

    private static getSearchFolders = (profile?: Profile, currentTdlFolder?: string): string[] => {
        // a web server that was started in "/" does not search the whole disk for "./", see fileAccess.ts
        const searchFolders = (profile?.getSearchPaths() ?? []).map(expandSearchPath).filter((folder) => isFileAllowed(folder, "read"));
        return currentTdlFolder === undefined ? searchFolders : [expandSearchPath(currentTdlFolder), ...searchFolders];
    };

    /**
     * Find a display or database file that a window has asked for, see resolveTdlFileName().
     *
     * @throws in web mode, when the visitors may not see this file. A file that is not found is also refused if it
     *         was searched in a folder that they may not see, so that nobody can find out what is there.
     */
    static findFile = async (fileName: string, profile?: Profile, currentTdlFolder?: string): Promise<string | undefined> => {
        const fullFileName = await this.resolveTdlFileName(fileName, profile, currentTdlFolder);
        let searchedNames = [fullFileName ?? fileName];
        if (fullFileName === undefined && !isAbsoluteFilePath(fileName)) {
            searchedNames = this.getSearchFolders(profile, currentTdlFolder).map((folder) => path.join(folder, fileName));
        }
        searchedNames.forEach((name) => requireFileAccess(name, "read", fileName));
        return fullFileName;
    };

    // ------------------------- db ------------------------------

    static readDb = async (fileName: string, profile?: Profile, currentTdlFolder?: string): Promise<Record<string, string>[] | undefined> => {
        const fullFileName = await this.findFile(fileName, profile, currentTdlFolder);
        if (fullFileName === undefined) {
            Log.debug("readDb() cannot find file", fileName);
            return undefined;
        }
        this.requireLocalFile(fullFileName);
        return this.parseDb(await fs.promises.readFile(fullFileName, "utf-8"));
    };

    static parseDb = (dbFileContents: string): Record<string, string>[] => {
        return new DbParser(dbFileContents).parse();
    };

    // ------------------------- displays ------------------------------

    /**
     * Check if the contents of a file is a display. All displays have a Canvas.
     */
    static verifyTdl = (tdl: unknown): tdl is type_tdl => {
        if (typeof tdl !== "object" || tdl === null) {
            return false;
        }
        const canvas = (tdl as { Canvas?: unknown }).Canvas;
        return typeof canvas === "object" && canvas !== null && !Array.isArray(canvas);
    };

    /**
     * Read a display file and convert it to a TDL if it has another format.
     *
     * @param tdlFileName a relative name, e.g. "abc.tdl" or "ABC/abc.bob", an absolute path, or a web address
     * @param convertEdlSuffix whether the names of other displays in this file get the suffix .tdl
     * @param openFileNames the files that are being read and that contain this one, for example as a template
     * @param outerMacros the macros that the display is opened with. TDM keeps some settings of a .bob file as numbers,
     *                    they are filled in there. Undefined if they are not known, for example for the File Converter.
     *
     * @returns undefined if the file is not found or it is not a display
     */
    static readTdlFile = async (
        tdlFileName: string,
        profile?: Profile,
        currentTdlFolder?: string,
        convertEdlSuffix: boolean = false,
        openFileNames: string[] = [],
        outerMacros?: type_macros_tdl,
    ): Promise<{ tdl: type_tdl; fullTdlFileName: string } | undefined> => {
        let fullTdlFileName: string | undefined = undefined;
        try {
            fullTdlFileName = await this.findFile(tdlFileName, profile, currentTdlFolder);
        } catch (e) {
            if (openFileNames.length === 0) {
                throw e;
            }
            // the rest of the file that contains this one can be shown
            Log.error("Skip a part of", openFileNames[openFileNames.length - 1], e);
        }
        Log.debug("full tdl file name", fullTdlFileName);
        if (fullTdlFileName === undefined) {
            Log.error("readTdlFile() cannot find file", tdlFileName);
            return undefined;
        }
        // a file that contains itself, directly or through other files, would be read for ever
        const openFileName = isRemotePath(fullTdlFileName) ? new URL(fullTdlFileName).href : fullTdlFileName;
        if (openFileNames.includes(openFileName)) {
            Log.error(fullTdlFileName, "contains itself, it is not read again");
            return undefined;
        }
        const tdlFileType = this.tdlFileType(fullTdlFileName);

        let tdl: Record<string, any> = {};
        if (tdlFileType === "tdl" || tdlFileType === "json") {
            tdl = await this.readJSON(fullTdlFileName);
        } else if (tdlFileType === "bob") {
            const bobJson = await this.readXml(fullTdlFileName, "display");
            await BobPropertyConverter.parseBob(bobJson["display"], tdl, fullTdlFileName, convertEdlSuffix, [...openFileNames, openFileName], outerMacros);
        } else if (tdlFileType === "plt") {
            const pltJson = await this.readXml(fullTdlFileName, "databrowser");
            await BobPropertyConverter.parsePlt(pltJson, tdl);
        } else if (tdlFileType === "edl") {
            const edlContents = await this.readText(fullTdlFileName);
            const edlJSON = EdlConverter.convertEdltoJSON(edlContents.split(/\r?\n/), 0);
            EdlConverter.parseEdl(edlJSON, tdl, false, fullTdlFileName, convertEdlSuffix);
        } else if (tdlFileType === "stp") {
            const stpContents = await this.readText(fullTdlFileName);
            const stpJSON = StpConverter.convertStpToJSON(stpContents.split(/\r?\n/));
            StpConverter.parseStp(stpJSON, tdl);
        } else {
            Log.error("Unknow file type", tdlFileName);
            return undefined;
        }

        if (!this.verifyTdl(tdl)) {
            Log.error(fullTdlFileName, "is not a display file, it has no Canvas");
            return undefined;
        }
        return {
            fullTdlFileName: fullTdlFileName,
            tdl: tdl,
        };
    };

    static getBlankWhiteTdl = () => {
        const result: type_tdl = {
            Canvas: structuredClone(defaultCanvasTdl),
        };

        return result;
    };

    // ------------------------- file converter ------------------------------

    private static getConvertedFileName = (fileName: string, destinationFolder: string) => {
        return path.join(destinationFolder, replaceForeignDisplayExtension(path.basename(fileName)));
    };

    /**
     * Convert an EDM, Phoebus or StripTool file and save it as a .tdl file.
     *
     * @param destinationFolder by default the folder of the original file
     *
     * @returns undefined if the file is not found or it is not a display, then nothing is saved
     */
    static readEdlAndSaveTdl = async (
        edlFileName: string,
        destinationFolder: string | undefined = undefined,
        profile: Profile | undefined = undefined,
        convertEdlSuffix: boolean = false,
    ) => {
        Log.debug("Trying to read edl file", edlFileName);
        const tdlResult = await this.readTdlFile(edlFileName, profile, undefined, convertEdlSuffix);
        if (tdlResult !== undefined) {
            const { tdl, fullTdlFileName } = tdlResult;
            const newFileName = this.getConvertedFileName(fullTdlFileName, destinationFolder ?? path.dirname(fullTdlFileName));
            fs.writeFileSync(newFileName, JSON.stringify(tdl, null, 4));
        }
        return tdlResult;
    };

    /**
     * Convert one file for the File Converter. A problem is a part of the report, it does not stop the converter.
     *
     * @returns whether the new file is there
     */
    static convertFile = async (sourceFileName: string, destinationFolder: string, report: type_reportConversion): Promise<boolean> => {
        const destFileName = this.getConvertedFileName(sourceFileName, destinationFolder);
        report({ type: "one-file-conversion-started", srcFileName: sourceFileName, destFileName, status: "converting" });
        const startTime = Date.now();
        let reason: string | undefined = undefined;
        const missingParts = BobPropertyConverter.missingParts = new Set<string>();
        try {
            if (!isForeignDisplayFile(sourceFileName) || await this.readEdlAndSaveTdl(sourceFileName, destinationFolder, undefined, true) === undefined) {
                reason = "It was not found, or it is not a display file that TDM can convert.";
            }
        } catch (e) {
            Log.error("Cannot convert", sourceFileName, e);
            reason = `${e}`;
        }
        BobPropertyConverter.missingParts = undefined;
        this.reportResult(sourceFileName, destFileName, Date.now() - startTime, reason, report, [...missingParts]);
        return reason === undefined;
    };

    private static reportResult = (
        srcFileName: string, destFileName: string, timeDurationMs: number, reason: string | undefined, report: type_reportConversion, missingParts: string[] = [],
    ) => {
        report({
            type: "one-file-conversion-finished", srcFileName, destFileName, timeDurationMs,
            status: reason === undefined ? "success" : "failed", reason, missingParts,
        });
    };

    /** Something that was not converted but should be in the destination folder, too */
    private static reportProblem = (srcFileName: string, destFileName: string, error: unknown, report: type_reportConversion) => {
        Log.error("Cannot copy", srcFileName, error);
        report({ type: "one-file-conversion-started", srcFileName, destFileName, status: "converting" });
        this.reportResult(srcFileName, destFileName, 0, `${error}`, report);
    };

    /**
     * Convert the files in a folder for the File Converter, and copy the other files if the destination is another folder.
     * Files that are in the destination already are replaced.
     *
     * @param maxDepth number of folder levels, 1 for the files in this folder only
     * @param report gets the start and the result of each conversion, and what could not be copied
     * @param skippedFolder the converted files may be saved in a folder of the source, they are not a part of it
     */
    static convertFolder = async (
        sourceFolder: string,
        destinationFolder: string,
        maxDepth: number,
        report: type_reportConversion,
        skippedFolder: string = fs.realpathSync.native(destinationFolder),
    ): Promise<void> => {
        if (maxDepth === 0) {
            return;
        }

        let entries: fs.Dirent[] = [];
        // without links, and with the capital letters that the folder has on the disk
        let realSourceFolder = "";
        let isSameFolder = false;
        try {
            fs.mkdirSync(destinationFolder, { recursive: true });
            entries = fs.readdirSync(sourceFolder, { withFileTypes: true });
            realSourceFolder = fs.realpathSync.native(sourceFolder);
            isSameFolder = realSourceFolder === fs.realpathSync.native(destinationFolder);
        } catch (e) {
            this.reportProblem(sourceFolder, destinationFolder, e, report);
            return;
        }

        // The copies come first: an old "a.tdl", or on some disks "a.TDL", may have the name of a converted file and must not replace it.
        const isCopied = (entry: fs.Dirent) => !entry.isDirectory() && !isForeignDisplayFile(entry.name);
        for (const entry of [...entries.filter(isCopied), ...entries.filter((entry) => !isCopied(entry))]) {
            const sourceName = path.join(sourceFolder, entry.name);
            const destinationName = path.join(destinationFolder, entry.name);
            if (entry.isDirectory()) {
                if (path.join(realSourceFolder, entry.name) !== skippedFolder) {
                    await this.convertFolder(sourceName, destinationName, maxDepth - 1, report, skippedFolder);
                }
            } else if (!isCopied(entry)) {
                await this.convertFile(sourceName, destinationFolder, report);
            } else if (!isSameFolder) {
                try {
                    if (entry.isSymbolicLink() && fs.statSync(sourceName).isDirectory()) {
                        throw new Error("It is a link to a folder, the files in it are not converted.");
                    }
                    fs.copyFileSync(sourceName, destinationName);
                } catch (e) {
                    this.reportProblem(sourceName, destinationName, e, report);
                }
            }
        }
    };
}
