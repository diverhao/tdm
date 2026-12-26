import fs from "fs";
import path from "path";
import { Profile } from "./Profile";
import { v4 as uuidv4, validate as uuidValidate } from "uuid";
import { Log } from "../../common/Log";
import { FileReader } from "../file/FileReader";
import { generateDefaultProfile, generateForAllProfilesProfile } from "../../common/ProfileCategoryGenerators";

/**
 * Represents the profiles contained in the JSON-style file. If the file cannot be read, the profiles are only in memory.
 */
export class Profiles {
    private _profiles: Record<string, Profile> = {};
    private _filePath: string = "";
    private _selectedProfileName: string = "";

    constructor(filePath: string, profilesJson: Record<string, any>) {
        this.updateProfiles(filePath, profilesJson);
    }

    // --------------------- read file and serialize ---------------------

    updateProfiles = (filePath: string, profilesJson: Record<string, any>) => {
        this._filePath = filePath;
        // empty the current profiles
        for (const profileName of Object.keys(this._profiles)) {
            delete this._profiles[profileName];
        }
        // fill in the new ones
        for (let profileName in profilesJson) {
            this._profiles[profileName] = new Profile(profileName, profilesJson[profileName]);
        }
    }

    /**
     * Read the profiles file, or create it if it does not exist. An existing file is never overwritten.
     *
     * @throws {Error<string>} when the file is not a valid profiles file, or it cannot be created. The profiles
     * in memory are not changed then.
     */
    createProfiles = (filePath: string) => {
        const profilesJson = Profiles.readProfilesJsonSync(filePath);
        if (profilesJson !== undefined) {
            this.updateProfiles(filePath, profilesJson);
            return;
        }
        const contents = JSON.stringify(new Profiles(filePath, {}).serialize(), null, 4);
        try {
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            // "wx" fails if the file exists
            fs.writeFileSync(filePath, contents, { flag: "wx" });
        } catch (e) {
            throw new Error(`Profiles file ${filePath} does not exist and cannot be created: ${e instanceof Error ? e.message : e}`);
        }
        this.updateProfiles(filePath, {});
    }

    /**
     * Read profiles file in synchronous manner. The profile is validated.
     *
     * @returns the profiles json object, or `undefined` if the file does not exist
     * @throws {Error<string>} when the file exists but it is not a valid profiles file. The message has the reason.
     */
    static readProfilesJsonSync = (filePath: string): Record<string, any> | undefined => {
        if (!fs.existsSync(filePath)) {
            return undefined;
        }
        const profilesJson = FileReader.readJSONsync(filePath);
        try {
            Profiles.validateProfiles(profilesJson);
        } catch (e) {
            throw new Error(`${filePath} is not a valid profiles file: ${e instanceof Error ? e.message : e}`);
        }
        return profilesJson;
    };

    /**
     * Serialize the profiles. <br>
     * 
     * If a category or an entry of the default profile is not in a profile, add it.
     */
    serialize = (): Record<string, Record<string, any>> => {
        const profilesObj: Record<string, Record<string, any>> = {};
        const defaultGeneralProfile = generateDefaultProfile();

        // if the input JSON object does not have "For All Profiles" profile, add one in the beginning
        if (Object.keys(this._profiles).includes("For All Profiles") === false) {
            const forAllProfilesProfileObj = generateForAllProfilesProfile();
            profilesObj["For All Profiles"] = forAllProfilesProfileObj;
        }

        for (const profileName in this._profiles) {
            const profile = this._profiles[profileName];
            let profileObj = structuredClone(profile.getContents());

            // do not merge "For All Profiles" with the default profile, it is not a real profile
            if (profileName !== "For All Profiles") {
                const defaultProfile = structuredClone(defaultGeneralProfile);
                for (let categoryName of Object.keys(defaultProfile)) {
                    const defaultCategoryContents = defaultProfile[categoryName];
                    if (profileObj[categoryName] !== undefined) {
                        profileObj[categoryName] = { ...defaultCategoryContents, ...profileObj[categoryName] };
                    } else {
                        if (categoryName === "About") {
                            profileObj = { "About": defaultCategoryContents, ...profileObj };
                        } else {
                            profileObj[categoryName] = { ...defaultCategoryContents };
                        }
                    }
                }
            }
            profilesObj[profileName] = profileObj;
        }

        // make a hard copy
        return structuredClone(profilesObj);
    };

    // ------------------ validate JSON -----------------

    /**
     * Check profiles JSON object <br>
     *
     * profiles --> profile --> category --> entry
     *
     * Example format:
     *    .
     *    ├── profile_1
     *    │   ├── EPICS Custom Environment
     *    │   │   ├── DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830: "The customized EPICS environment"
     *    │   │   ├── Default Search Paths
     *    │   │   │   ├── DESCRIPTION: "Default search path"
     *    │   │   │   └── value: ["./", "/home/ringop/opi/"]
     *    │   │   └── Default TDL Files
     *    │   │       ├── DESCRIPTION: "tdl files that are opened upon the profile is selected."
     *    │   │       └── value: ["./rf/rfAll.tdl", "/home/ringphy/test01.tdl", "magnetAll.tdl"]
     *    │   ├── EPICS Environment
     *    │   │   ├── DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830: "The basic EPICS environment"
     *    │   │   ├── EPICS_CA_ADDR_LIST
     *    │   │   │   ├── DESCRIPTION: "The hosts for PV name search"
     *    │   │   │   └── value: ["192.168.1.1", "linac.fel.duke.edu", "10.1.20.255"]
     *    │   │   └── EPICS_CA_AUTO_ADDR_LIST: ""
     *    │   │       ├── DESCRIPTION: "If the "broadcast addresses are used in the PV name search. [Yes|No]"
     *    │   │       └── value: "Yes"
     *    │   └── SQL Database
     *    │       ├── DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830: "SQL database configuration."
     *    │       ├── IP_Address
     *    │       │   ├── DESCRIPTION: "SQL server IP address"
     *    │       │   └── value: "1.2.3.4"
     *    │       └── Users
     *    │           ├── DESCRIPTION: "Database users"
     *    │           └── value: ["John Doe", "Jane Doe"]
     *    ├── profile_2 ...
     *    └── profile_3 ...
     *
     * @param {Record<string, any>} profilesJSON The JSON format profiles
     * @throws {Error<string>} when the format is wrong
     */
    static validateProfiles = (profilesJSON: Record<string, any>) => {
        for (let profileName of Object.keys(profilesJSON)) {
            const profile = profilesJSON[profileName];
            if (typeof profile !== "object") {
                const errMsg = `Profile ${profileName} is not an object.`;
                throw new Error(errMsg);
            }
            this.validateProfile(profileName, profile);
        }
    };

    static validateProfile = (profileName: string, profile: Record<string, any>) => {
        for (let categoryName of Object.keys(profile)) {
            const category = profile[categoryName];
            if (typeof category !== "object") {
                const errMsg = `Profile ${profileName}'s category ${categoryName} is not an object.`;
                throw new Error(errMsg);
            }
            this.validateCategory(categoryName, category);
        }
    };

    static validateCategory = (categoryName: string, category: Record<string, any>) => {
        let hasDescription = false;

        for (let entryName of Object.keys(category)) {
            const entry = category[entryName];
            // a description
            if (entryName.includes("DESCRIPTION_") && uuidValidate(entryName.split("_")[1])) {
                hasDescription = true;
                if (typeof entry !== "string") {
                    const errMsg = `Category ${categoryName}'s description is not a string.`;
                    throw new Error(errMsg);
                }
            }
            // a regular entry
            else {
                if (typeof entry !== "object") {
                    const errMsg = `Category ${categoryName}'s entry ${entryName} is not an object.`;
                    throw new Error(errMsg);
                }
                this.validateEntry(entryName, entry);
            }
        }
        if (!hasDescription) {
            const descriptionName = `DESCRIPTION_${uuidv4()}`;
            category[descriptionName] = "Put your description here.";
        }
    };

    static validateEntry = (entryName: string, entry: Record<string, any>) => {
        let hasDescription = false;
        for (let key of Object.keys(entry)) {
            if (key === "value") {
                const val = entry[key];
                this.validateVal(entryName, val);
            } else if (key === "DESCRIPTION") {
                hasDescription = true;
                const val = entry[key];
                if (typeof val !== "string") {
                    const errMsg = `Entry ${entryName}'s description is not a string.`;
                    Log.error('-1', errMsg);
                }
            } else if (key === "type") {
                const val = entry[key];
                if (typeof val !== "string") {
                    const errMsg = `Entry ${entryName}'s type is not a string.`;
                    Log.error('-1', errMsg);
                }
            } else if (key === "choices") {
                const val = entry[key];
                if (!Array.isArray(val)) {
                    const errMsg = `Entry ${entryName}'s choices is not a string array.`;
                    Log.error('-1', errMsg);
                }
            } else {
                const errMsg = `Entry ${entryName} should not have a ${key} property.`;
                Log.error('-1', errMsg);
            }
        }
        if (!hasDescription) {
            entry["DESCRIPTION"] = "Put your description here.";
        }
    };

    static validateVal = (entryName: string, val: any) => {
        if (!(Array.isArray(val) || typeof val === "string")) {
            const errMsg = `Entry ${entryName}'s value is not a string or array.`;
            throw new Error(errMsg);
        }

        if (Array.isArray(val)) {
            for (let element of val) {
                if (typeof element !== "string" && !Array.isArray(element)) {
                    const errMsg = `Entry ${entryName}'s value is not a string array.`;
                    throw new Error(errMsg);
                }
            }
        }
    }

    // ------------------ getters and setters -----------------------

    /**
     * Get the Profile object
     *
     * @param {string} name Profile name. Returns `undefined` when such profile does not exist.
     */
    getProfile = (name: string): Profile | undefined => {
        return this._profiles[name];
    };

    getProfileNames = (): string[] => {
        return Object.keys(this._profiles);
    };

    /**
     * Get the name of the first profile that can be selected. "For All Profiles" is only a set of common
     * settings, and it is not always the first one in the file.
     *
     * @returns {string} empty string if there is no such profile
     */
    getFirstProfileName = (): string => {
        return this.getProfileNames().find(name => name !== "For All Profiles") ?? "";
    };

    /**
     * Get the selected Profile object
     *
     * @returns {Profile | undefined} If selected profile does not exist or no profile is selected, returns `undefined`
     */
    getSelectedProfile = (): Profile | undefined => {
        return this._profiles[this._selectedProfileName];
    };

    /**
     * Get the selected profile name
     *
     * @returns {string} Selected profile name. If no profile is selected, returns empty string
     */
    getSelectedProfileName = (): string => {
        return this._selectedProfileName;
    };

    setSelectedProfileName = (name: string) => {
        if (this.getProfile(name) === undefined) {
            const errMsg = `No such a profile ${name}`;
            throw new Error(errMsg);
        }
        this._selectedProfileName = name;
    }

    clearSelectedProfileName = () => {
        this._selectedProfileName = "";
    }

    getLogFile = () => {
        try {
            const profile = this.getProfile("For All Profiles");
            const logfile = profile?.getEntry("Log", "General Log File");
            if (logfile !== undefined) {
                return logfile
            } else {
                return "";
            }
        } catch (e) {
            return "";
        }
    }

    getFilePath = () => {
        return this._filePath;
    };
}
