import * as fs from "fs";
import path from "path";
import { Log } from "../../common/Log";
import { type_dbd_field, type_dbd_menu, type_dbd_menus, type_dbd_record, type_dbd_records, verifyDbdMenus, verifyDbdRecords } from "../../common/types/type_dbd";
import { Dbd } from "../../common/Dbd";

// These characters inside a quoted text of a .dbd file would confuse the regular expressions
// that find the brackets. They are replaced by private-use characters while the file is parsed.
const DBD_PLACEHOLDERS: Record<string, string> = {
    "(": "\uE000",
    ")": "\uE001",
    "{": "\uE002",
    "}": "\uE003",
};

/**
 * Reads the record types and menus of EPICS from the .dbd files that are shipped with TDM.
 */
export class DbdReader {
    // ------------------------- all files -------------------------

    /**
     * Loads the bundled EPICS Base record-type and menu definitions.
     *
     * The method scans the DBD resource directory, parses `*Record.dbd` and
     * `menu*.dbd` files, validates the definitions, and returns a `Dbd`
     * instance containing entries keyed by name.
     *
     * @throws If a bundled definition does not match its runtime schema.
     * @returns The validated record-type and menu definitions.
     */
    static readAllDbdFiles = () => {
        const recordTypes: type_dbd_records = {};
        const menus: type_dbd_menus = {};
        // all record types include dbCommon.dbd, it is parsed only once
        const includedFiles = new Map<string, Record<string, type_dbd_field>>();

        // this folder contains *Record.dbd, dbCommon.dbd, and menu*.dbd from EPICS base 7.0.4.1
        const dbdDir = path.join(__dirname, "../../common/resources/dbd/");
        for (const baseName of fs.readdirSync(dbdDir)) {
            // only read *Record.dbd and menu*.dbd
            if (baseName.endsWith(".dbd") && (baseName.includes("Record") || baseName.startsWith("menu"))) {
                const result = this.readRecordTypeDbdFile(path.join(dbdDir, baseName), includedFiles);
                for (const menu of result["menus"]) {
                    menus[menu["name"]] = menu;
                }
                for (const recordType of result["recordTypes"]) {
                    recordTypes[recordType["name"]] = recordType;
                }
            }
        }
        // just in case there is anything wrong
        verifyDbdMenus(menus);
        verifyDbdRecords(recordTypes);
        return new Dbd(recordTypes, menus);
    };

    // ------------------------- one file --------------------------

    // read a *Record.dbd and menu*.dbd file, it may contain menu(...){...} and recordtype(...){...}
    private static readRecordTypeDbdFile = (fileName: string, includedFiles: Map<string, Record<string, type_dbd_field>>) => {
        const result: { menus: type_dbd_menu[]; recordTypes: type_dbd_record[] } = { menus: [], recordTypes: [] };
        // the whole file as one string, comments removed
        const dbFileContents = this.readDbdFileRemoveComments(fileName).replaceAll("\n", " ");
        // a 2 and 1/2 feet long regex to find out all recordtype(...){...} entries in a .dbd file
        const regRecordType =
            /recordtype([^(]*)\(([^)]*)\)([\s\t\n]*)\{([\t\s\n]*)(((([\t\n\s]*)include([\t\s\n]*)\"([^"]*)\"([\t\n\s]*))|(([\t\n\s]*)field([\t\s\n]*)\(([^)]*),([^)]*)\)([\t\n\s]*)\{([\t\n\s]*)((([\t\n\s]*)([a-z0-9A-Z]+)([\t\n\s]*)\(([\t\n\s]*)([^)]*)([\t\n\s]*)\)([\t\n\s]*))*)([\t\n\s]*)\}([\t\n\s]*)))*)([\t\s\n]*)\}/g;
        const regRecordTypeHeader = /recordtype([^(]*)\(([^)]*)\)/;
        const regMenu =
            /menu([\s\n\t]*)\(([\s\n\t]*)([a-z0-9A-Z]+)([\s\n\t]*)\)([\s\n\t]*)\{([\s\n\t]*)((([\t\s\n]*)choice([\s\n\t]*)\(([\t\s\n]*)([^)]+),([\s\t\n]*)([^)]+)([\t\s\n]*)\)([\t\s\n]*))*)([\s\n\t]*)\}/g;

        for (const menu of dbFileContents.match(regMenu) ?? []) {
            result["menus"].push(this.parseDbdMenu(menu));
        }

        // parse each recordtype(...){...}
        for (const recordType of dbFileContents.match(regRecordType) ?? []) {
            const recordTypeHeader = recordType.match(regRecordTypeHeader)?.[0];
            if (recordTypeHeader !== undefined) {
                result["recordTypes"].push({
                    name: recordTypeHeader.replace("recordtype", "").replace("(", "").replace(")", ""),
                    // parse {field(...){...} field(...){...} ...}
                    fields: this.parseDbdRecordTypeBody(recordType.replace(recordTypeHeader, ""), fileName, includedFiles),
                });
            }
        }
        return result;
    };

    // read a dbd file that only contains a list of fields(...){...}, basically it is dbCommon.dbd
    private static readFieldsDbdFile = (fileName: string, includedFiles: Map<string, Record<string, type_dbd_field>>) => {
        const dbFileContents = this.readDbdFileRemoveComments(fileName).replaceAll("\n", " ");
        return this.parseDbdRecordTypeBody(dbFileContents, fileName, includedFiles);
    };

    /**
     * Read a .dbd file without its comments. The brackets inside quoted texts are replaced by
     * placeholders, `plainDbdText()` puts them back.
     */
    private static readDbdFileRemoveComments = (fullFileName: string): string => {
        const lines = fs.readFileSync(fullFileName, "utf-8").split("\n");
        return lines.map(line => {
            let result = "";
            let insideQuote = false;
            for (let ii = 0; ii < line.length; ii++) {
                const char = line[ii];
                if (insideQuote && char === "\\") {
                    // an escaped quote does not end the text
                    result += char + (line[ii + 1] ?? "");
                    ii++;
                    continue;
                }
                if (char === `"`) {
                    insideQuote = !insideQuote;
                } else if ((char === "#" || char === "%") && !insideQuote) {
                    break;
                }
                result += insideQuote ? DBD_PLACEHOLDERS[char] ?? char : char;
            }
            return result;
        }).join("\n");
    };

    // ---------------------- parts of a file ----------------------

    // parse the body part of a recordtype(...){...}
    private static parseDbdRecordTypeBody = (recordTypeBody: string, fileName: string, includedFiles: Map<string, Record<string, type_dbd_field>>) => {
        const regField =
            /(((field([\b\n\t]*)\(([^(]*),([^(]*)\)([\t\n\s]*)\{([\t\n\s]*)((([a-zA-Z0-9]+)\(([^)]*)\)([\t\n\s]*))*)([\t\n\s]*)\})|(include([\t\s\n]*)\"([^"]*)\"))+)/g;

        const regFieldHead = /field([\b\n\t]*)\(([^(]*),([^(]*)\)/g;
        const regFieldBody = /\{([\t\n\s]*)((([a-zA-Z0-9]+)\(([^)]*)\)([\t\n\s]*))*)([\t\n\s]*)\}/g;
        const regFieldBodyElement = /([a-zA-Z0-9]+)\(([^)]*)\)/g;

        const result: Record<string, type_dbd_field> = {};

        for (const field of recordTypeBody.match(regField) ?? []) {
            // include
            if (field.trim().startsWith("include")) {
                let includeFileName = field.replace("include", "").replaceAll(`"`, "").trim();
                if (!path.isAbsolute(includeFileName)) {
                    includeFileName = path.join(path.dirname(fileName), includeFileName);
                }
                let includedFields = includedFiles.get(includeFileName);
                if (includedFields === undefined) {
                    includedFields = this.readFieldsDbdFile(includeFileName, includedFiles);
                    includedFiles.set(includeFileName, includedFields);
                }
                Object.assign(result, structuredClone(includedFields));
                continue;
            }

            const resultField: type_dbd_field = { TYPE: "", NAME: "" };
            // field(NAME, TYPE)
            const header = field.match(regFieldHead);
            if (header?.length === 1) {
                const [fieldName, fieldType, ...others] = header[0].replace(/field([^(]*)\(/, "").split(",");
                if (fieldType !== undefined && others.length === 0) {
                    resultField["TYPE"] = this.plainDbdText(fieldType);
                    resultField["NAME"] = this.plainDbdText(fieldName);
                }
            } else {
                Log.error("Wrong field header in", fileName, header);
            }
            // {prompt("...") promptgroup("...") ...}
            const body = field.match(regFieldBody);
            if (body === null) {
                Log.error("Wrong field body in", fileName, field);
            } else if (body.length === 1) {
                for (const element of body[0].match(regFieldBodyElement) ?? []) {
                    const [name, value] = element.split("(");
                    resultField[this.plainDbdText(name)] = this.plainDbdText(value);
                }
            }
            result[resultField["NAME"]] = resultField;
        }

        return result;
    };

    // parse a menu entry menu(...){choice(..., ...) choice(..., ...) ...}
    private static parseDbdMenu = (menuContents: string): type_dbd_menu => {
        const regMenuHeader = /menu([\s\n\t]*)\(([\s\n\t]*)([a-z0-9A-Z]+)([\s\n\t]*)\)/g;
        const regMenuChoice = /choice([\s\n\t]*)\(([\t\s\n]*)([^)]+),([\s\t\n]*)([^)]+)([\t\s\n]*)\)/g;
        const header = menuContents.match(regMenuHeader)?.[0] ?? "";
        const choices = (menuContents.match(regMenuChoice) ?? []).map(choice => {
            const [choiceName, ...choiceContent] = choice.trim().replaceAll("choice", "").replace("(", "").split(",");
            return {
                choiceName: choiceName.trim(),
                choiceContent: this.plainDbdText(choiceContent.join(",")),
            };
        });
        return {
            name: header.replace("menu", "").replaceAll("(", "").replaceAll(")", ""),
            choices: choices,
        };
    };

    /**
     * Remove the syntax, i.e. closing brackets and quotes, from a piece of a .dbd file, then put back the
     * brackets that belong to the text.
     */
    private static plainDbdText = (text: string): string => {
        let result = text.replaceAll(")", "").trim().replaceAll(`"`, "");
        for (const [bracket, placeholder] of Object.entries(DBD_PLACEHOLDERS)) {
            result = result.replaceAll(placeholder, bracket);
        }
        return result;
    };
}
