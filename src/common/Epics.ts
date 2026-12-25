import type { type_iaChannelInfo } from "./GlobalVariables";


/**
 * The types and enums below are defined in the epics-tca library. We define them locally
 * so that we can use it in web-tdm.
 */

// -------------------- PV access ----------------------

// todo: rename to type_pva_value_primitive
type Primitive = number | number[] | bigint | bigint[] | string | string[] | boolean | boolean[];

// todo: rename to type_pva_value_record
export interface PvaRecord {
    [key: string]: Primitive | PvaRecord;
}

export type type_pva_value = PvaRecord | Primitive;


export enum NDArray_ColorMode {
    mono,
    bayer,
    rgb1,
    rgb2,
    rgb3,
    yuv444,
    yuv422,
    yuv411,
};


export enum PVA_STATUS_TYPE {
    OK = 0,
    WARNING = 1,
    ERROR = 2,
    FATAL = 3,
    OKOK = 255
}

export type type_pva_status = {
    type: PVA_STATUS_TYPE;
    message?: string;
    callTree?: string;
};


// ----------------- channel access --------------------

export enum Channel_DBR_TYPE {
    NOT_AVAILABLE = -1,
    DBR_STRING = 0,
    DBR_INT = 1,
    DBR_SHORT = 1,
    DBR_FLOAT,
    DBR_ENUM,
    DBR_CHAR,
    DBR_LONG,
    DBR_DOUBLE,
    DBR_STS_STRING,
    DBR_STS_INT = 8,
    DBR_STS_SHORT = 8,
    DBR_STS_FLOAT,
    DBR_STS_ENUM,
    DBR_STS_CHAR,
    DBR_STS_LONG,
    DBR_STS_DOUBLE,
    DBR_TIME_STRING,
    DBR_TIME_INT = 15,
    DBR_TIME_SHORT = 15,
    DBR_TIME_FLOAT,
    DBR_TIME_ENUM,
    DBR_TIME_CHAR,
    DBR_TIME_LONG,
    DBR_TIME_DOUBLE,
    DBR_GR_STRING,
    DBR_GR_INT = 22,
    DBR_GR_SHORT = 22,
    DBR_GR_FLOAT,
    DBR_GR_ENUM,
    DBR_GR_CHAR,
    DBR_GR_LONG,
    DBR_GR_DOUBLE,
    DBR_CTRL_STRING,
    DBR_CTRL_INT = 29,
    DBR_CTRL_SHORT = 29,
    DBR_CTRL_FLOAT,
    DBR_CTRL_ENUM,
    DBR_CTRL_CHAR,
    DBR_CTRL_LONG,
    DBR_CTRL_DOUBLE,
    DBR_PUT_ACKT,
    DBR_PUT_ACKS,
    DBR_STSACK_STRING,
    DBR_CLASS_NAME,
}

export enum Channel_ACCESS_RIGHTS {
    NOT_AVAILABLE = -1,
    NO_ACCESS = 0,
    READ_ONLY,
    WRITE_ONLY,
    READ_WRITE,
}

export enum CA_ALARM_SEVRITY {
    NO_ALARM,
    MINOR,
    MAJOR,
    INVALID,
}

export enum CA_ALARM_STATUS {
    NO_ALARM,
    READ,
    WRITE,
    HIHI,
    HIGH,
    LOLO,
    LOW,
    STATE,
    COS,
    COMM,
    TIMEOUT,
    HWLIMIT,
    CALC,
    SCAN,
    LINK,
    SOFT,
    BAD_SUB,
    UDF,
    DISABLE,
    SIMM,
    READ_ACCESS,
    WRITE_ACCESS,
}

export type type_dbr_value = number | number[] | string | string[];

export type type_dbrData_value = {
    value: type_dbr_value;
}

export type type_dbr_meta_all = {
    // STS, TIME, GR, and CTRL
    status: CA_ALARM_STATUS,
    severity: CA_ALARM_SEVRITY,
    // TIME
    secondsSinceEpoch: number,
    nanoSeconds: number,
    // GR and CTRL numbered type PV (CHAR, INT, SHORT, LONG, FLOAT, and DOUBLE)
    units: string,
    // GR_FLOAT, GR_DOUBLE, CTRL_FLOAT and CTRL_DOULBE
    padding: number,
    precision: number,
    // GR and CTRL numbered type PV
    upper_display_limit: number,
    lower_display_limit: number,
    upper_alarm_limit: number,
    upper_warning_limit: number,
    lower_warning_limit: number,
    lower_alarm_limit: number,
    // CTRL numbered type PV
    upper_ctrl_limit: number,
    lower_ctrl_limit: number,
    // GR_ENUM and CTRL_ENUM
    number_of_string_used: number,
    strings: string[],
};

export type type_dbr_meta = Partial<type_dbr_meta_all>;

export type type_dbrData = type_dbrData_value & type_dbr_meta;


// -------------------- none-epics-tca -----------------


export enum menuScan {
    "Passive",
    "Event",
    "I/O Intr",
    "10 second",
    "5 second",
    "2 second",
    "1 second",
    ".5 second",
    ".2 second",
    ".1 second",
};


export enum pvaValueDisplayType {
    NOT_DEFINED,
    OBJECT_RAW_FIELD,
    OBJECT_VALUE_FIELD,
    PRIMITIVE_RAW_FIELD,
    PRIMITIVE_VALUE_FIELD
}


/**
 * Simple verification for DBR data
 */
export const verifyDbrData = (data: unknown): data is type_dbrData => {
    return typeof data === "object" && data !== null && "value" in data && isIaValue(data.value);
};

const EPICS_CHANNEL_NAME_REGEX = /^[A-Za-z0-9_\-:.\[\]<>;]+$/;

/**
 * Checks whether a raw EPICS PV/channel name contains only characters allowed
 * letters, digits, `_`, `-`, `:`, `.`, `[`, `]`, `<`, `>`, and `;`.
 *
 * This validates name syntax only; it does not check whether the channel exists.
 */
export function verifyChannelName(name: string): boolean {
    return EPICS_CHANNEL_NAME_REGEX.test(name);
}


export enum ChannelProtocol {
    CA,
    PVA,
    LOC,
    GLB
};


/** Widget alarm colors include a state distinct from an IOC's INVALID alarm. */
export enum ChannelSeverity {
    NO_ALARM,
    MINOR,
    MAJOR,
    INVALID,
    NOT_CONNECTED,
}

export const channelPrefixes = {
    [ChannelProtocol.CA]: "ca://",
    [ChannelProtocol.PVA]: "pva://",
    [ChannelProtocol.LOC]: "loc://",
    [ChannelProtocol.GLB]: "glb://",
} as const;

export function getChannelProtocol(name: string, defaultProtocol?: unknown): ChannelProtocol {
    name = name.trim();
    if (name.startsWith("ca://")) return ChannelProtocol.CA;
    if (name.startsWith("pva://")) return ChannelProtocol.PVA;
    if (name.startsWith("loc://")) return ChannelProtocol.LOC;
    if (name.startsWith("glb://")) return ChannelProtocol.GLB;
    return defaultProtocol === "PVA" ? ChannelProtocol.PVA : ChannelProtocol.CA;
}

/** The IPC event selects the protocol. A PVA field path is part of the identity. */
export function channelKey(protocol: ChannelProtocol, bareName: string): string | undefined {
    const valid = protocol === ChannelProtocol.PVA
        ? bareName.split("/").every(verifyChannelName)
        : verifyChannelName(bareName);
    return valid ? channelPrefixes[protocol] + bareName : undefined;
}

/** Expand a default protocol and strip internal declarations for registry lookups. */
export function normalizeChannelName(name: string, defaultProtocol?: unknown): string | undefined {
    name = name.trim();
    const protocol = getChannelProtocol(name, defaultProtocol);
    const prefix = channelPrefixes[protocol];
    if (protocol === ChannelProtocol.LOC || protocol === ChannelProtocol.GLB) {
        const info = parseIaChannelName(name);
        return info && prefix + info.channelName;
    }
    return channelKey(protocol, name.startsWith(prefix) ? name.slice(prefix.length) : name);
}

/**
 * Extract the name even before macro expansion, when it cannot be validated
 * yet. Brackets in names (such as loc://row:[0]) are legal. Only a JSON
 * string list starts an enum declaration.
 */
export function stripIaDeclaration(name: string) {
    if (!name.startsWith("loc://") && !name.startsWith("glb://")) return name;
    return name.split(/=|:\s*\[\s*"/, 1)[0].trim();
}

export type type_pva_value_pv_request = "value" | "" | "value.index" | "index";

export interface PvaFieldType {
    name?: string;
    typeIndex?: string;
    size?: number;
    fields?: Record<string, PvaFieldType>;
}

export function pvaFieldType(root: PvaFieldType | undefined, path: string) {
    if (!path) return root;
    for (const field of path.split(".")) root = root?.fields?.[field];
    return root;
}

/** The value to display or write is relative to the requested field. */
export function pvaValueRequest(type?: PvaFieldType): type_pva_value_pv_request {
    const isEnum = (field?: PvaFieldType) =>
        field?.fields?.index?.typeIndex === "0x22" && field.fields.choices?.typeIndex === "0x68";
    if (isEnum(type)) return "index";
    const value = type?.fields?.value;
    if (!value) return "";
    return isEnum(value) ? "value.index" : "value";
}

// these are not in epics-tca


export enum PVA_ALARM_SEVRITY {
    NO_ALARM,
    MINOR,
    MAJOR,
    INVALID,
    UNDEFINED
}

export enum PVA_ALARM_STATUS {
    NONE,
    DEVICE,
    DRIVER,
    RECORD,
    DB,
    CONF,
    UNDEFINED,
    CLIENT,
}


export type type_IaValue = string | number | string[] | number[];


export function isIaValue(value: unknown): value is type_IaValue {
    return typeof value === "string" || (typeof value === "number" && Number.isFinite(value))
        || (Array.isArray(value) && (value.every(v => typeof v === "string") || value.every(Number.isFinite)));
}

export type type_local_channel_data = {
    value: type_IaValue;
    enumChoices: string[];
    secondsSinceEpoch: number;
    nanoSeconds: number;
};

export type type_global_channel_data = type_local_channel_data;

export function isInternalChannelData(data: unknown): data is type_local_channel_data {
    return verifyDbrData(data) && typeof data.secondsSinceEpoch === "number" && typeof data.nanoSeconds === "number"
        && "enumChoices" in data && Array.isArray(data.enumChoices) && data.enumChoices.every(v => typeof v === "string");
}

export type ChannelSample = type_dbrData | type_pva_value | type_local_channel_data | type_global_channel_data;

// Always put samples in a batch. A single PVA waveform is itself an array.
export type ChannelBatch = Record<string, ChannelSample[]>;

/** JSON cannot encode PVA 64-bit integers. Preserve exact values outside the safe number range. */
export function stringifyChannelData(data: unknown, space?: number) {
    return JSON.stringify(data, function (this: Record<string, unknown>, key, value) {
        // epics-tca installs BigInt.toJSON. The replacer receives its rounded
        // number, so recover the original integer from the containing object.
        const original = this[key];
        if (typeof original !== "bigint") return value;
        return Number.isSafeInteger(Number(original)) ? Number(original) : original.toString();
    }, space);
}

/**
 * Parse an internal-channel expression into its protocol (`ChannelProtocol.LOC`
 * for `loc://`, `ChannelProtocol.GLB` for `glb://`), bare name, enum choices,
 * and initial value. An omitted initial value defaults to `0`; an enum value
 * may be either a choice index or a choice string.
 *
 * The returned `channelName` has no `loc://` or `glb://` prefix; that is carried
 * by `channelProtocol`. E.g. `loc://ABC:["OFF", "ON"] = 1` gives
 * `{ channelProtocol: ChannelProtocol.LOC, channelName: "ABC", enumChoices: ["OFF", "ON"], value: 1 }`.
 *
 * The channel-name portion follows the same character rules as a CA/PVA
 * channel name. A local channel expression does not contain a display-window
 * suffix. The main process supplies the window scope.
 *
 * @returns `undefined` when the channel name, expression, initial value, or
 * enum definition is invalid.
 */
export const parseIaChannelName = (channelNameExpr: string): type_iaChannelInfo | undefined => {
    const expression = channelNameExpr.trim();
    const protocolMatch = expression.match(/^(loc:\/\/|glb:\/\/)/);
    if (protocolMatch === null) {
        return undefined;
    }

    const protocol = protocolMatch[1];
    const channelProtocol = protocol === "loc://" ? ChannelProtocol.LOC : ChannelProtocol.GLB;
    const expressionWithoutProtocol = expression.slice(protocol.length);
    let equalsIndex = -1;
    let insideString = false;
    let previousCharacterWasEscape = false;
    for (let index = 0; index < expressionWithoutProtocol.length; index++) {
        const character = expressionWithoutProtocol[index];
        if (insideString) {
            if (previousCharacterWasEscape) {
                previousCharacterWasEscape = false;
            } else if (character === "\\") {
                previousCharacterWasEscape = true;
            } else if (character === `"`) {
                insideString = false;
            }
        } else if (character === `"`) {
            insideString = true;
        } else if (character === "=") {
            equalsIndex = index;
            break;
        }
    }
    const nameAndEnumExpr = (
        equalsIndex === -1
            ? expressionWithoutProtocol
            : expressionWithoutProtocol.slice(0, equalsIndex)
    ).trim();
    const initialValueExpr = equalsIndex === -1
        ? undefined
        : expressionWithoutProtocol.slice(equalsIndex + 1).trim();
    if (nameAndEnumExpr === "" || initialValueExpr === "") {
        return undefined;
    }

    let channelNameBody = nameAndEnumExpr;
    let enumChoicesExpr: string | undefined;

    // An enum declaration is a trailing colon followed by a JSON string
    // array. Work backwards so colons and brackets remain legal in the
    // channel name itself.
    for (let colonIndex = nameAndEnumExpr.lastIndexOf(":"); colonIndex >= 0;
        colonIndex = colonIndex === 0 ? -1 : nameAndEnumExpr.lastIndexOf(":", colonIndex - 1)) {
        const possibleEnumChoicesExpr = nameAndEnumExpr.slice(colonIndex + 1).trim();
        if (!possibleEnumChoicesExpr.startsWith("[") || !possibleEnumChoicesExpr.endsWith("]")) {
            continue;
        }

        const possibleEnumBody = possibleEnumChoicesExpr.slice(1, -1).trim();
        if (possibleEnumBody !== "" && !possibleEnumBody.startsWith(`"`)) {
            continue;
        }

        try {
            if (Array.isArray(JSON.parse(possibleEnumChoicesExpr))) {
                channelNameBody = nameAndEnumExpr.slice(0, colonIndex).trim();
                enumChoicesExpr = possibleEnumChoicesExpr;
                break;
            }
        } catch {
            // A malformed enum expression will subsequently fail the
            // regular channel-name validation.
        }
    }

    if (channelNameBody === "") {
        return undefined;
    }

    if (!verifyChannelName(channelNameBody)) {
        return undefined;
    }

    // bare name: the protocol is returned separately in channelProtocol
    const channelName = channelNameBody;

    try {
        if (enumChoicesExpr !== undefined) {
            const enumChoices: unknown = JSON.parse(enumChoicesExpr);
            if (!Array.isArray(enumChoices)
                || enumChoices.length === 0
                || !enumChoices.every((choice) => typeof choice === "string")) {
                return undefined;
            }

            if (initialValueExpr === undefined) {
                return { channelProtocol, channelName, enumChoices, value: 0 };
            }

            const initialValue: unknown = JSON.parse(initialValueExpr);
            if (typeof initialValue === "number") {
                if (!Number.isInteger(initialValue)
                    || initialValue < 0
                    || initialValue >= enumChoices.length) {
                    return undefined;
                }
                return { channelProtocol, channelName, enumChoices, value: initialValue };
            }

            if (typeof initialValue === "string") {
                const choiceIndex = enumChoices.indexOf(initialValue);
                if (choiceIndex === -1) {
                    return undefined;
                }
                return { channelProtocol, channelName, enumChoices, value: choiceIndex };
            }

            return undefined;
        }

        if (initialValueExpr === undefined) {
            return { channelProtocol, channelName, enumChoices: [], value: 0 };
        }

        const initialValue: unknown = JSON.parse(initialValueExpr);
        if (isIaValue(initialValue)) {
            return { channelProtocol, channelName, enumChoices: [], value: initialValue };
        }
    } catch {
        return undefined;
    }

    return undefined;
}
