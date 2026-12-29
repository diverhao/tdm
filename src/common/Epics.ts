/**
 * The types and enums below are also defined in the epics-tca library in the main process.
 * The renderer process cannot use that code, so they are repeated here.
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


// ----------------- channel access --------------------

/** A DBR_STRING has 40 bytes, the last one is always 0. */
export const CA_STRING_BYTES = 39;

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


// -------------------- PV access, not in epics-tca --------------------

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

export type type_pva_value_pv_request = "value" | "" | "value.index" | "index";

export interface PvaFieldType {
    name?: string;
    typeIndex?: string;
    size?: number;
    fields?: Record<string, PvaFieldType>;
}

/**
 * The type of one field of a PV, undefined if there is no such field.
 *
 * The possible members of a union and the fields of the elements of an array are not fields of the PV: a server sends
 * and writes only the whole union or array.
 */
export function pvaFieldType(root: PvaFieldType | undefined, path: string) {
    if (!path) return root;
    for (const field of path.split(".")) {
        const isUnionOrArray = root?.typeIndex === "0x81" || root?.typeIndex === "0x88" || root?.typeIndex === "0x89";
        root = !isUnionOrArray && root?.fields && Object.hasOwn(root.fields, field) ? root.fields[field] : undefined;
    }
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

/** Type names of the structures that hold one value. Their other fields describe it: alarm, time stamp, limits and so on. */
const SINGLE_VALUE_TYPE = /^epics:nt\/NT(Scalar|ScalarArray|Enum):/;

/**
 * Whether a PUT may go to this field. An IOC does not refuse a PUT to a field that only describes the value: PVXS then
 * writes 0 to the record, because the message has no value.
 */
export function canPutPvaField(root: PvaFieldType | undefined, path: string): boolean {
    let type = root;
    let rest = path;
    while (rest !== "") {
        if (SINGLE_VALUE_TYPE.test(type?.name ?? "")) return rest === "value" || rest === "value.index";
        const [field, ...others] = rest.split(".");
        type = type?.fields?.[field];
        rest = others.join(".");
    }
    return true;
}


// -------------------- channel names --------------------

export enum ChannelProtocol {
    CA,
    PVA,
    LOC,
    GLB
};

export const channelPrefixes = {
    [ChannelProtocol.CA]: "ca://",
    [ChannelProtocol.PVA]: "pva://",
    [ChannelProtocol.LOC]: "loc://",
    [ChannelProtocol.GLB]: "glb://",
} as const;

/** loc:// and glb:// names are narrow, because an enum declaration and an initial value may follow the name. */
const INTERNAL_CHANNEL_NAME = /^[A-Za-z0-9_\-:.\[\]<>;]+$/;

/**
 * A CA or PVA name. EPICS base refuses only whitespace, control characters and quotes in a record name
 * (dbRecordNameValidate() in dbLexRoutines.c). After the field name may come a `$` for a long string and
 * a JSON filter, which does contain quotes: `A:B.VAL{"dbnd":{"abs":1}}`.
 */
const EPICS_CHANNEL_NAME = /^[^\s"'\p{Cc}]+?(\.\w*\$?(\[[^\]"']*\])?\{[^\p{Cc}]*\})?$/u;

/** `$(NAME)` or `${NAME}`, but not the `$` of a long string in front of a filter: `A.DESC${"ts":{}}`. */
const UNRESOLVED_MACRO = /\$(\(|\{(?!\s*["}]))/;

/** Checks the syntax of a name without its protocol. It does not check whether the channel exists. */
function isEpicsChannelName(name: string): boolean {
    return EPICS_CHANNEL_NAME.test(name) && !UNRESOLVED_MACRO.test(name) && !name.includes("://");
}

export function getChannelProtocol(name: string, defaultProtocol?: unknown): ChannelProtocol {
    name = name.trim();
    if (name.startsWith("ca://")) return ChannelProtocol.CA;
    if (name.startsWith("pva://")) return ChannelProtocol.PVA;
    if (name.startsWith("loc://")) return ChannelProtocol.LOC;
    if (name.startsWith("glb://")) return ChannelProtocol.GLB;
    return defaultProtocol === "PVA" ? ChannelProtocol.PVA : ChannelProtocol.CA;
}

function isBareChannelName(protocol: ChannelProtocol, name: string): boolean {
    switch (protocol) {
        case ChannelProtocol.CA: return isEpicsChannelName(name);
        // the slash separates the PV name from the field path
        case ChannelProtocol.PVA: return name.split("/").every(isEpicsChannelName);
        default: return INTERNAL_CHANNEL_NAME.test(name);
    }
}

/** The IPC event selects the protocol. A PVA field path is part of the identity. */
export function channelKey(protocol: ChannelProtocol, bareName: string): string | undefined {
    return isBareChannelName(protocol, bareName) ? channelPrefixes[protocol] + bareName : undefined;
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
    // a macro of a .bob file can have a "=" inside: loc://$(P=IOC1):A = 3
    return (/^(?:\$\((?:[^()]|\([^()]*\))*\)|\$\{[^{}]*\}|(?!=|:\s*\[\s*").)*/s.exec(name)?.[0] ?? name).trim();
}

/**
 * An internal-access (IA) channel expression, split into its parts.
 *
 * E.g. `glb://ABC = 3.2` is
 * `{ channelProtocol: ChannelProtocol.GLB, channelName: "ABC", enumChoices: [], value: 3.2 }`.
 *
 * Produced by `parseIaChannelName()`; used to create a `LocChannel` or `GlbChannel`.
 */
export type type_iaChannelInfo = {
    /** `ChannelProtocol.LOC` for `loc://`, `ChannelProtocol.GLB` for `glb://` */
    channelProtocol: ChannelProtocol;
    /** bare name, without `loc://` or `glb://`, e.g. `ABC` */
    channelName: string;
    /** enum choices, e.g. `["OFF", "ON"]`; empty if the channel is not an enum */
    enumChoices: string[];
    /** initial value; `0` if the expression has none. For an enum, the choice index. */
    value: type_IaValue;
};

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
 * The channel name has narrower character rules than a CA/PVA name. A local
 * channel expression does not contain a display-window suffix. The main process
 * supplies the window scope.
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

    if (!isBareChannelName(channelProtocol, channelNameBody)) {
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

        // from the macro that a Boolean PV of a .bob file starts with, which can also be "TRUE" as in Phoebus
        if (/^(true|false)$/i.test(initialValueExpr)) {
            return { channelProtocol, channelName, enumChoices: [], value: initialValueExpr.toLowerCase() === "true" ? 1 : 0 };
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


// -------------------- channel values --------------------

/** Widget alarm colors include a state distinct from an IOC's INVALID alarm. */
export enum ChannelSeverity {
    NO_ALARM,
    MINOR,
    MAJOR,
    INVALID,
    NOT_CONNECTED,
}

export type type_IaValue = string | number | string[] | number[];

/** A string, a finite number or a homogeneous array of them: what loc:// and glb:// hold, and what may be written. */
export function isIaValue(value: unknown): value is type_IaValue {
    return typeof value === "string" || Number.isFinite(value)
        // every() skips the elements that are missing
        || (Array.isArray(value) && !value.includes(undefined) && (value.every(v => typeof v === "string") || value.every(Number.isFinite)));
}

/** The value of a CA sample. Unlike isIaValue(), NaN and Infinity count: records use them, mostly with an alarm. */
export function isDbrValue(value: unknown): value is type_dbr_value {
    return typeof value === "string" || typeof value === "number"
        || (Array.isArray(value) && (value.every(v => typeof v === "string") || value.every(v => typeof v === "number")));
}

/**
 * Simple verification for DBR data received from an IOC
 */
export const verifyDbrData = (data: unknown): data is type_dbrData => {
    return typeof data === "object" && data !== null && "value" in data && isDbrValue(data.value);
};

/**
 * Whether the whole text is a number, such as "5" or " -1.2e3 ". It tells a constant from a PV name:
 * parseFloat() also accepts names that merely start with a digit, such as "5VPS:Current".
 */
export function isNumericText(text: string): boolean {
    return text.trim() !== "" && !Number.isNaN(Number(text));
}

export type type_local_channel_data = {
    value: type_IaValue;
    /** The value is an empty array, but its elements were texts before. A text for it is read as texts again. */
    isEmptyTextArray?: boolean;
    enumChoices: string[];
    secondsSinceEpoch: number;
    nanoSeconds: number;
};

export type type_global_channel_data = type_local_channel_data;

export function isInternalChannelData(data: unknown): data is type_local_channel_data {
    return verifyDbrData(data) && isIaValue(data.value) && typeof data.secondsSinceEpoch === "number" && typeof data.nanoSeconds === "number"
        && "enumChoices" in data && Array.isArray(data.enumChoices) && data.enumChoices.every(v => typeof v === "string");
}

export type ChannelSample = type_dbrData | type_pva_value | type_local_channel_data | type_global_channel_data;

// Always put samples in a batch. A single PVA waveform is itself an array.
export type ChannelBatch = Record<string, ChannelSample[]>;


// -------------------- JSON for channel data --------------------

/** Marks a number that JSON cannot express, for example {"~num":"NaN"}. */
const NON_FINITE_TAG = "~num";

type NonFiniteEncoding = "tag" | "null";

/** The value that JSON.stringify() can write without loss, or the same reference if nothing has to change. */
function toJsonValue(value: unknown, nonFinite: NonFiniteEncoding): unknown {
    switch (typeof value) {
        case "number":
            // JSON.stringify() itself writes null for a non-finite number
            return Number.isFinite(value) || nonFinite === "null" ? value : { [NON_FINITE_TAG]: String(value) };
        case "bigint":
            return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
        case "object":
            if (value === null) return value;
            if (Array.isArray(value)) return toJsonArray(value, nonFinite);
            // typed arrays, dates and buffers have their own JSON form. A PVA field can have the name toJSON.
            if (ArrayBuffer.isView(value) || ("toJSON" in value && typeof value.toJSON === "function")) return value;
            return toJsonObject(value as Record<string, unknown>, nonFinite);
        default:
            return value;
    }
}

function toJsonArray(values: unknown[], nonFinite: NonFiniteEncoding): unknown[] {
    let result = values;
    for (let index = 0; index < values.length; index++) {
        const value = values[index];
        if (typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) continue;
        const converted = toJsonValue(value, nonFinite);
        if (Object.is(converted, value)) continue;
        if (result === values) result = values.slice();
        result[index] = converted;
    }
    return result;
}

function toJsonObject(record: Record<string, unknown>, nonFinite: NonFiniteEncoding): Record<string, unknown> {
    let result = record;
    for (const key of Object.keys(record)) {
        const value = record[key];
        const converted = toJsonValue(value, nonFinite);
        if (Object.is(converted, value)) continue;
        if (result === record) result = { ...record };
        result[key] = converted;
    }
    return result;
}

/**
 * JSON for channel data. PVA 64-bit integers outside the safe number range become strings. NaN and
 * Infinity are tagged for parseChannelData(), or written as null for clients that expect plain JSON.
 *
 * Only values that need it are replaced beforehand. A replacer function would run for every element
 * of a waveform.
 */
export function stringifyChannelData(data: unknown, options: { space?: number; nonFinite?: NonFiniteEncoding } = {}): string {
    return JSON.stringify(toJsonValue(data, options.nonFinite ?? "tag"), undefined, options.space);
}

/** Parse the text made by stringifyChannelData(), including the tagged numbers. */
export function parseChannelData(text: string): unknown {
    const data: unknown = JSON.parse(text);
    return text.includes(`"${NON_FINITE_TAG}"`) ? restoreNonFinite(data) : data;
}

function restoreNonFinite(value: unknown): unknown {
    if (typeof value !== "object" || value === null) return value;
    if (Array.isArray(value)) {
        for (let index = 0; index < value.length; index++) {
            if (typeof value[index] === "object") value[index] = restoreNonFinite(value[index]);
        }
        return value;
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length === 1 && keys[0] === NON_FINITE_TAG) return Number(record[NON_FINITE_TAG]);
    for (const key of keys) {
        if (typeof record[key] === "object") record[key] = restoreNonFinite(record[key]);
    }
    return record;
}
