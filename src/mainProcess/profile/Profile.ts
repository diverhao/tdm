import { isCategoryDescription } from "../../common/ProfileCategoryGenerators";
import { Log } from "../../common/Log";

export class Profile {
    private _contents: Record<string, any>;
    _name: string;

    constructor(name: string, contents: Record<string, any>) {
        this._contents = contents;
        this._name = name;
    }


    /**
     * Convert the values to strings. An entry without a value is left out, as if it was not set.
     */
    convertToTcaInput = (): Record<string, any> => {
        const contentsCopy = structuredClone(this._contents);

        for (let categoryName of Object.keys(this._contents)) {
            const category = this._contents[categoryName];
            const categoryCopy = contentsCopy[categoryName];

            for (const entryName of Object.keys(category)) {
                if (isCategoryDescription(entryName)) {
                    delete categoryCopy[entryName];
                    continue;
                }

                const entry = category[entryName]?.["value"];
                if (entry === undefined || entry === null) {
                    delete categoryCopy[entryName];
                    continue;
                }

                // convert number/string array to string separated by space
                if (Array.isArray(entry)) {
                    let result = "";
                    for (let ii = 0; ii < entry.length; ii++) {
                        let elementRaw = entry[ii];
                        if (elementRaw === undefined || elementRaw === null) {
                            continue;
                        }
                        // special case: if the user sets "DO NOT SET" for the following properties,
                        //               replace it to an invalid IP address 0.0.0.0.0 so that this
                        //               property is ignored. 
                        if (entryName === "EPICS_CA_ADDR_LIST"
                            || entryName === "EPICS_PVA_ADDR_LIST"
                            || entryName === "EPICS_CA_NAME_SERVERS"
                            || entryName === "EPICS_PVA_NAME_SERVERS"
                        ) {
                            if (elementRaw === "DO NOT SET") {
                                elementRaw = "0.0.0.0.0";
                            }
                        }
                        const element = elementRaw.toString();
                        result = `${result} ${element}`;
                    }
                    categoryCopy[entryName] = result.trim();
                } else {
                    // convert number/string to string
                    categoryCopy[entryName] = entry.toString().trim();
                }
            }
        }
        return contentsCopy;
    };

    getContents = () => {
        return this._contents;
    };
    getName = () => {
        return this._name;
    };

    /**
     * @returns `undefined` if they are not set. A single path can also be a text instead of a list.
     */
    getSearchPaths = (): string[] | undefined => {
        const searchPaths = this.getEntry("EPICS Custom Environment", "Default Search Paths");
        if (searchPaths === undefined) {
            return undefined;
        }
        return [searchPaths].flat().filter(searchPath => typeof searchPath === "string");
    };

    /**
     * @returns a copy, so that the caller cannot change the profile. It is empty if there are no default files.
     */
    getDefaultTdlFiles = (): string[] => {
        const tdlFileNames = this.getEntry("EPICS Custom Environment", "Default TDL Files");
        return Array.isArray(tdlFileNames) ? [...tdlFileNames] : [];
    };

    getCategory = (categoryName: string) => {
        return this._contents[categoryName];
    };

    /**
     * @returns the pairs of a name and a value. Other rows would stop the display from opening, they are left out.
     */
    getMacros = (): [string, string][] => {
        const macros: unknown = this.getEntry("EPICS Custom Environment", "Macros");
        if (!Array.isArray(macros)) {
            return [];
        }
        return macros.filter(macro => {
            const isPair = Array.isArray(macro) && macro.length === 2 && macro.every(text => typeof text === "string");
            if (!isPair) {
                Log.error(`Macro ${JSON.stringify(macro)} of profile ${this.getName()} is ignored, it is not a name and a value.`);
            }
            return isPair;
        });
    }

    getMode = (): "editing" | "operating" => {
        return this.getModeEntry("Default Mode");
    }

    getManuallyOpenedTdlMode = (): "editing" | "operating" => {
        return this.getModeEntry("Manually Opened TDL Mode");
    }

    /** A display can only be opened in one of the two modes, but the profile may have any text. */
    private getModeEntry = (entryName: string): "editing" | "operating" => {
        const mode = `${this.getEntry("EPICS Custom Environment", entryName)}`.trim().toLowerCase();
        return mode === "editing" ? "editing" : "operating";
    }

    getEditable = () => {
        return this.getEntry("EPICS Custom Environment", "Editable") === "Yes";
    }

    getManuallyOpenedTdlEditable = () => {
        return this.getEntry("EPICS Custom Environment", "Manually Opened TDL Editable") === "Yes";
    }

    /**
     * Get the value of an entry. It is `undefined` if the category, the entry or its value does not exist.
     */
    getEntry = (categoryName: string, entryName: string) => {
        return this.getCategory(categoryName)?.[entryName]?.["value"];
    };


    getEpicsLogLevel = () => {
        return this.getEntry("EPICS Custom Environment", "EPICS Log Level");
    }

    getDisablePut = (): string => {
        return `${this.getEntry("EPICS Custom Environment", "Disable PUT") ?? ""}`.trim();
    }

}
