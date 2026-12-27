import * as path from 'path';
import { promises as fsPromises } from 'fs';
import { Log } from '../../common/Log';

type type_fontTable = { offset: number, length: number };

/**
 * Collection of methods for reading system font names.
 *
 * Only the header and the "name" table of each font file are read. All other contents,
 * which can be many MB per file, are not needed.
 */
export class LocalFontsReader {

    // ----------------------- table directory -----------------------

    // the file starts with a header, the number of tables is at 4
    static TABLE_COUNT_OFFSET = 4;
    static HEADER_SIZE = 12;
    // then one entry for each table: tag, checksum, offset and length, 4 bytes each
    static TABLE_ENTRY_SIZE = 16;
    // a larger name table is from a damaged file
    static MAX_NAME_TABLE_SIZE = 4 * 1024 * 1024;

    /**
     * Read a part of the file.
     *
     * @returns undefined if the file is too short
     */
    private static readBytes = async (file: fsPromises.FileHandle, offset: number, length: number): Promise<Buffer | undefined> => {
        const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, offset);
        return bytesRead === length ? buffer : undefined;
    };

    private static readTableDirectory = async (file: fsPromises.FileHandle): Promise<Map<string, type_fontTable> | undefined> => {
        const header = await this.readBytes(file, 0, this.HEADER_SIZE);
        if (header === undefined) {
            return undefined;
        }
        const count = header.readUInt16BE(this.TABLE_COUNT_OFFSET);
        const directory = await this.readBytes(file, this.HEADER_SIZE, count * this.TABLE_ENTRY_SIZE);
        if (directory === undefined) {
            return undefined;
        }
        const tables = new Map<string, type_fontTable>();
        for (let entry = 0; entry < directory.length; entry += this.TABLE_ENTRY_SIZE) {
            const tag = directory.toString("latin1", entry, entry + 4);
            tables.set(tag, { offset: directory.readUInt32BE(entry + 8), length: directory.readUInt32BE(entry + 12) });
        }
        return tables;
    };

    // --------------------------- name table -----------------------

    // name IDs: the family for all applications, and the family for applications that know only 4 styles
    static TYPOGRAPHIC_FAMILY = 16;
    static FAMILY = 1;

    /**
     * Find a name in the name table.
     *
     * It is the first name with this ID. If that one is not in Latin letters, the English one is preferred.
     */
    private static getName = (nameTable: Buffer, wantedNameId: number): string | undefined => {
        // a damaged table may promise more records than it has
        const count = Math.min(nameTable.readUInt16BE(2), Math.floor((nameTable.length - 6) / 12));
        const storage = nameTable.readUInt16BE(4);
        let firstName: string | undefined = undefined;

        for (let ii = 0; ii < count; ii++) {
            const record = 6 + ii * 12;
            if (nameTable.readUInt16BE(record + 6) !== wantedNameId) {
                continue;
            }
            const platformId = nameTable.readUInt16BE(record);
            const encodingId = nameTable.readUInt16BE(record + 2);
            const languageId = nameTable.readUInt16BE(record + 4);
            const start = storage + nameTable.readUInt16BE(record + 10);
            const end = start + nameTable.readUInt16BE(record + 8);
            const name = end > nameTable.length ? "" : this.decodeName(nameTable.subarray(start, end), platformId, encodingId);
            if (name === "") {
                continue;
            }
            if (firstName === undefined) {
                firstName = name;
                if (/^[\u0020-\u007e\u00a0-\u00ff]*$/.test(name)) {
                    return name;
                }
            }
            // English (United States) on Windows
            if (platformId === 3 && languageId === 0x0409) {
                return name;
            }
        }
        return firstName;
    };

    /**
     * @returns "" if the name is damaged, or in an encoding that is not known here
     */
    private static decodeName = (bytes: Buffer, platformId: number, encodingId: number): string => {
        let text = "";
        if (platformId === 0 || platformId === 3) {
            // Unicode and Windows use UTF-16 with the high byte first
            text = bytes.length % 2 === 0 ? Buffer.from(bytes).swap16().toString("utf16le") : "";
        } else if (encodingId === 0 || bytes.every((byte) => byte < 0x80)) {
            // Macintosh has one byte for each letter in its Roman encoding, the other ones have the same ASCII letters
            text = new TextDecoder("macintosh").decode(bytes);
        }
        return text.replaceAll("\0", "");
    };

    /**
     * Read the family name of a font file.
     *
     * @returns undefined if the file is damaged or it is not a complete font.
     */
    static readFamily = async (fontFileName: string): Promise<string | undefined> => {
        let file: fsPromises.FileHandle | undefined = undefined;
        try {
            file = await fsPromises.open(fontFileName, "r");
            const tables = await this.readTableDirectory(file);
            const nameTable = tables?.get("name");
            // a font for the operating system has all these tables
            if (nameTable === undefined || !tables?.has("post") || !tables.has("OS/2") || nameTable.length > this.MAX_NAME_TABLE_SIZE) {
                return undefined;
            }
            const names = await this.readBytes(file, nameTable.offset, nameTable.length);
            if (names === undefined) {
                return undefined;
            }
            return this.getName(names, this.TYPOGRAPHIC_FAMILY) ?? this.getName(names, this.FAMILY);
        } catch (e) {
            Log.debug("Cannot read font file", fontFileName, e);
            return undefined;
        } finally {
            await file?.close().catch(e => Log.debug("Cannot close font file", fontFileName, e));
        }
    };

    // --------------------------- higher level stuff -------------------------

    static getFontFolders = () => {
        const platform = process.platform;
        let folders: string[] = [];
        if (platform === "darwin") {
            folders = [
                path.join('/', 'Library', 'Fonts'),
                path.join('/', 'System', 'Library', 'Fonts')
            ];
            const home = process.env.HOME;
            if (home !== undefined) {
                folders.push(path.join(home, 'Library', 'Fonts'))
            }
        } else if (platform === "linux") {
            folders = [
                path.join('/', 'usr', 'share', 'fonts'),
                path.join('/', 'usr', 'local', 'share', 'fonts')
            ];
            const home = process.env.HOME;
            if (home !== undefined) {
                folders.push(path.join(home, '.fonts'));
                folders.push(path.join(home, '.local', 'share', 'fonts'));
            }
        } else if (platform === "win32") {
            const appDataFolder = process.env.APPDATA;
            if (appDataFolder !== undefined) {
                folders.push(path.join(path.resolve(appDataFolder, '..'), 'Local', 'Microsoft', 'Windows', 'Fonts'));
            }
            const winDir = process.env.windir || process.env.WINDIR;
            if (winDir !== undefined) {
                folders.push(path.join(winDir, 'Fonts'));
            }
        } else {
            Log.error("OS", platform, "is not recognized");
        }
        return folders;
    }

    /**
     * Collect the font files in a folder and its sub-folders. Font collections (.ttc and .dfont) are
     * left out: they have no table directory at the start, so no name can be read from them.
     */
    static getFontFileNames = async (folderName: string, result: string[]) => {
        Log.debug("reading", folderName);
        try {
            const entries = await fsPromises.readdir(folderName, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.isDirectory()) {
                    await this.getFontFileNames(path.join(folderName, entry.name), result);
                } else if (entry.isFile()) {
                    const ext = path.extname(entry.name).toLowerCase();
                    if (ext === '.ttf' || ext === '.otf') {
                        result.push(path.join(folderName, entry.name));
                    }
                } else {
                    // soft link ...
                    Log.debug("Skip font", entry.name, "it is not a file or folder");
                }
            }
        } catch (e) {
            // not all systems have all the folders
            if ((e as NodeJS.ErrnoException).code === "ENOENT") {
                Log.debug("No font folder", folderName);
            } else {
                Log.error("Error reading folder", folderName, e);
            }
        }
    }

    /**
     * Read the family names of all fonts on this computer. A name can appear several times.
     */
    static readLocalFontFamilies = async (): Promise<string[]> => {
        const fontFiles: string[] = [];
        for (const folder of this.getFontFolders()) {
            await this.getFontFileNames(folder, fontFiles);
        }

        // only a few files at a time, the first windows are loading from the disk in the meantime
        const families: (string | undefined)[] = [];
        let next = 0;
        const readFiles = async () => {
            while (next < fontFiles.length) {
                const ii = next++;
                families[ii] = await this.readFamily(fontFiles[ii]);
            }
        };
        await Promise.all(Array.from({ length: 8 }, readFiles));

        return families.filter(family => family !== undefined);
    }
}
