import { Log } from "../Log";
import { FieldType, PrimitiveFieldType, TypeSchema, typeSchemaAdditionalProperties } from "./type_schema";

export type type_TypeCheckError = {
    expected: string;
    message: string;
    path: string;
    received: string;
    valuePreview: string;
};

/**
 * The first value that does not fit. The texts for the user are made only from the final result, because
 * most mismatches are just an alternative of a union that does not apply.
 */
type type_TypeMismatch = {
    /** relative to the checked value, such as `actions[0].label`; empty for the value itself */
    path: string;
    expectedType: FieldType | "plain object";
    value: unknown;
};

/** Truncates text to a safe length for inclusion in an error message. */
const truncateForError = (text: string, maxLength: number = 240) => {
    if (text.length <= maxLength) {
        return text;
    }
    return `${text.slice(0, maxLength)}...`;
};

/** Creates a concise, serialized preview of a received value. */
const describeValue = (value: unknown) => {
    if (typeof value === "string") {
        return truncateForError(JSON.stringify(value));
    }
    if (value === undefined) {
        return "undefined";
    }
    try {
        const serialized = JSON.stringify(value);
        if (serialized !== undefined) {
            return truncateForError(serialized);
        }
    } catch {
        // Fall back to String(value) below.
    }
    return truncateForError(String(value));
};

/** Returns a human-readable name for a value's runtime type. */
const describeReceivedType = (value: unknown) => {
    if (value === undefined) {
        return "undefined";
    }
    if (value === null) {
        return "null";
    }
    if (Array.isArray(value)) {
        return "array";
    }
    return typeof value;
};

/** Summarizes an object schema by listing its field names. */
const describeSchema = (schema: TypeSchema) => {
    return `object {${Object.keys(schema).join(", ")}}`;
};

/** Formats a field type as a human-readable expectation. */
const describeExpectedType = (expectedType: FieldType | PrimitiveFieldType[] | string): string => {
    if (typeof expectedType === "string") {
        return expectedType;
    }
    if (Array.isArray(expectedType)) {
        return expectedType.map((item) => describeExpectedType(item)).join(" | ");
    }
    if ("arrayOfUnion" in expectedType) {
        const schemas = expectedType.arrayOfUnion as readonly TypeSchema[];
        return `Array<${schemas.map((schema: TypeSchema) => describeSchema(schema)).join(" | ")}>`;
    }
    if ("tuple" in expectedType) {
        const tupleDef = expectedType.tuple as readonly PrimitiveFieldType[];
        return `[${tupleDef.join(", ")}]`;
    }
    if ("arrayOfTuple" in expectedType) {
        const tupleDef = expectedType.arrayOfTuple as readonly PrimitiveFieldType[];
        return `Array<[${tupleDef.join(", ")}]>`;
    }
    if ("literalUnion" in expectedType) {
        const allowed = expectedType.literalUnion as readonly string[];
        return allowed.map((item: string) => JSON.stringify(item)).join(" | ");
    }
    if ("arrayOf" in expectedType) {
        return `Array<${describeExpectedType(expectedType.arrayOf)}>`;
    }
    if ("dictionaryOf" in expectedType) {
        const innerSchema = expectedType.dictionaryOf as TypeSchema;
        return `Record<string, ${describeSchema(innerSchema)}>`;
    }
    return describeSchema(expectedType);
};

/** Creates the error text for a failed type check. */
const createTypeCheckError = (mismatch: type_TypeMismatch): type_TypeCheckError => {
    const path = mismatch.path || "(root)";
    const expected = describeExpectedType(mismatch.expectedType);
    const received = describeReceivedType(mismatch.value);
    const valuePreview = describeValue(mismatch.value);
    return {
        expected,
        message: `[isOfType] Type check failed at "${path}": expected ${expected}, got ${received} (${valuePreview})`,
        path,
        received,
        valuePreview,
    };
};

const joinPath = (parent: string, child: string): string => {
    return child === "" || child.startsWith("[") || parent === "" ? parent + child : `${parent}.${child}`;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
    return typeof value === "object" && value !== null && !Array.isArray(value);
};

const createMismatch = (expectedType: type_TypeMismatch["expectedType"], value: unknown): type_TypeMismatch => {
    return { path: "", expectedType, value };
};

/** Checks one value against a field type and returns the first mismatch. */
function findMismatch(value: unknown, expectedType: FieldType): type_TypeMismatch | undefined {
    // union of primitive types, such as ["string", "undefined"]
    if (Array.isArray(expectedType)) {
        return expectedType.some((typeCandidate) => findMismatch(value, typeCandidate) === undefined) ? undefined : createMismatch(expectedType, value);
    }

    if (typeof expectedType === "string") {
        return isPrimitiveOfType(value, expectedType) ? undefined : createMismatch(expectedType, value);
    }

    // Array where each item matches one of several schemas: { arrayOfUnion: TypeSchema[] }
    if ("arrayOfUnion" in expectedType) {
        const schemas = expectedType.arrayOfUnion as readonly TypeSchema[];
        return Array.isArray(value)
            ? findItemMismatch(value, (item) => schemas.some((schema) => findObjectMismatch(item, schema) === undefined)
                ? undefined
                : createMismatch(expectedType, item))
            : createMismatch(expectedType, value);
    }

    // Fixed-length tuple of primitive types: { tuple: PrimitiveFieldType[] }
    if ("tuple" in expectedType) {
        const tupleDef = expectedType.tuple as readonly PrimitiveFieldType[];
        return Array.isArray(value) && value.length === tupleDef.length
            ? findItemMismatch(value, (item, index) => findMismatch(item, tupleDef[index]))
            : createMismatch(expectedType, value);
    }

    // Array of fixed-length tuples: { arrayOfTuple: PrimitiveFieldType[] }
    if ("arrayOfTuple" in expectedType) {
        const tupleDef = expectedType.arrayOfTuple as readonly PrimitiveFieldType[];
        return Array.isArray(value)
            ? findItemMismatch(value, (tuple) => Array.isArray(tuple) && tuple.length === tupleDef.length
                ? findItemMismatch(tuple, (item, index) => findMismatch(item, tupleDef[index]))
                : createMismatch(expectedType, tuple))
            : createMismatch(expectedType, value);
    }

    // String literal union: { literalUnion: string[] }
    if ("literalUnion" in expectedType) {
        const allowed = expectedType.literalUnion as readonly string[];
        return typeof value === "string" && allowed.includes(value) ? undefined : createMismatch(expectedType, value);
    }

    // Array of items of any field type: { arrayOf: FieldType }
    if ("arrayOf" in expectedType) {
        const itemType = expectedType.arrayOf as FieldType;
        return Array.isArray(value) ? findItemMismatch(value, (item) => findMismatch(item, itemType)) : createMismatch(expectedType, value);
    }

    // Dictionary of objects matching a schema: { dictionaryOf: TypeSchema }
    if ("dictionaryOf" in expectedType) {
        return isPlainObject(value) ? findDictionaryMismatch(value, expectedType.dictionaryOf as TypeSchema) : createMismatch(expectedType, value);
    }

    // Nested schema (object)
    return value === undefined ? createMismatch(expectedType, value) : findObjectMismatch(value, expectedType);
}

const isPrimitiveOfType = (value: unknown, expectedType: PrimitiveFieldType): boolean => {
    switch (expectedType) {
        case "string":
        case "number":
        case "boolean":
        case "undefined":
            return typeof value === expectedType;
        case "string[]":
            return Array.isArray(value) && value.every((v) => typeof v === "string");
        case "number[]":
            return Array.isArray(value) && value.every((v) => typeof v === "number");
        case "boolean[]":
            return Array.isArray(value) && value.every((v) => typeof v === "boolean");
        default:
            return false;
    }
};

const findItemMismatch = (
    items: readonly unknown[],
    findMismatchOfItem: (item: unknown, index: number) => type_TypeMismatch | undefined,
): type_TypeMismatch | undefined => {
    for (let index = 0; index < items.length; index++) {
        const mismatch = findMismatchOfItem(items[index], index);
        if (mismatch !== undefined) {
            return { ...mismatch, path: joinPath(`[${index}]`, mismatch.path) };
        }
    }
    return undefined;
};

const findDictionaryMismatch = (dictionary: Record<string, unknown>, schema: TypeSchema): type_TypeMismatch | undefined => {
    for (const [key, item] of Object.entries(dictionary)) {
        const mismatch = findObjectMismatch(item, schema);
        if (mismatch !== undefined) {
            return { ...mismatch, path: joinPath(key, mismatch.path) };
        }
    }
    return undefined;
};

function findObjectMismatch(obj: unknown, schema: TypeSchema): type_TypeMismatch | undefined {
    if (!isPlainObject(obj)) {
        return createMismatch("plain object", obj);
    }

    // Top-level dictionaryOf: every value in obj must match the inner schema
    if ("dictionaryOf" in schema && Object.keys(schema).length === 1) {
        return findDictionaryMismatch(obj, schema.dictionaryOf as TypeSchema);
    }

    for (const key in schema) {
        const mismatch = findMismatch(obj[key], schema[key]);
        if (mismatch !== undefined) {
            return { ...mismatch, path: joinPath(key, mismatch.path) };
        }
    }

    const additionalPropertiesType = schema[typeSchemaAdditionalProperties];
    if (additionalPropertiesType !== undefined) {
        for (const [key, value] of Object.entries(obj)) {
            if (Object.prototype.hasOwnProperty.call(schema, key)) {
                continue;
            }
            const mismatch = findMismatch(value, additionalPropertiesType);
            if (mismatch !== undefined) {
                return { ...mismatch, path: joinPath(key, mismatch.path) };
            }
        }
    }

    return undefined;
}

/**
 * Validates an object against a type schema, including nested objects, unions,
 * arrays, tuples, and dictionaries. Undeclared fields are ignored unless the
 * schema defines `typeSchemaAdditionalProperties`.
 *
 * @param obj The value to validate. The root value must be a plain object.
 * @param schema The schema that defines the required field types.
 * @returns The first type-check error, or `undefined` when the object is valid.
 */
export function getTypeCheckError(obj: unknown, schema: TypeSchema): type_TypeCheckError | undefined {
    const mismatch = findObjectMismatch(obj, schema);
    return mismatch && createTypeCheckError(mismatch);
}

/**
 * Checks whether an object matches a type schema. When validation fails, the
 * first error is written through `Log.error`.
 *
 * @param obj The value to validate. The root value must be a plain object.
 * @param schema The schema that defines the required field types.
 * @returns `true` when the object is valid; otherwise, `false`.
 */
export function isOfType(obj: unknown, schema: TypeSchema): boolean {
    const error = getTypeCheckError(obj, schema);
    if (error !== undefined) {
        Log.error(error.message);
        return false;
    }
    return true;
}
