/**
 * The schemas of the IPC messages, see IpcEventArgType.ts. A schema describes the data of a message at runtime,
 * and the type of the data is derived from it.
 */

// ---------------------- schemas and the types of their values ----------------------

export type type_IpcValueSchema<T = unknown> = {
    kind: "string" | "number" | "boolean" | "literal" | "optional" | "array" | "tuple" | "record" | "object" | "union" | "custom" | "unknown";
    expected: string;
    values?: readonly unknown[];
    item?: type_IpcValueSchema;
    items?: readonly type_IpcValueSchema[];
    fields?: Readonly<Record<string, type_IpcValueSchema>>;
    alternatives?: readonly type_IpcValueSchema[];
    validator?: (value: unknown) => boolean;
    /** Compile-time-only carrier for the value represented by this schema. */
    readonly __type?: T;
};

type InferIpcValueSchema<S extends type_IpcValueSchema<any>> =
    S extends type_IpcValueSchema<infer T> ? T : never;

type type_IpcOptionalValueSchema<T> = type_IpcValueSchema<T | undefined> & {
    kind: "optional";
};

type IpcOptionalFieldKeys<F extends Readonly<Record<string, type_IpcValueSchema<any>>>> = {
    [K in keyof F]-?: F[K] extends type_IpcOptionalValueSchema<any> ? K : never;
}[keyof F];

type InferIpcObjectFields<F extends Readonly<Record<string, type_IpcValueSchema<any>>>> =
    keyof F extends never
    ? Record<string, never>
    : {
        [K in Exclude<keyof F, IpcOptionalFieldKeys<F>>]: InferIpcValueSchema<F[K]>;
    } & {
        [K in IpcOptionalFieldKeys<F>]?: InferIpcValueSchema<F[K]>;
    };

export type InferIpcEventMap<R extends Readonly<Record<string, type_IpcValueSchema<any>>>> = {
    [K in keyof R]: InferIpcValueSchema<R[K]>;
};

export const ipcString = (): type_IpcValueSchema<string> => ({ kind: "string", expected: "string" });
export const ipcNumber = (): type_IpcValueSchema<number> => ({ kind: "number", expected: "finite number" });
export const ipcBoolean = (): type_IpcValueSchema<boolean> => ({ kind: "boolean", expected: "boolean" });

export const ipcLiteral = <const T extends readonly (string | number | boolean | null)[]>(...values: T): type_IpcValueSchema<T[number]> => ({
    kind: "literal",
    expected: values.map((value) => JSON.stringify(value)).join(" | "),
    values: values,
});

export const ipcOptional = <T>(item: type_IpcValueSchema<T>): type_IpcOptionalValueSchema<T> => ({
    kind: "optional",
    expected: `${item.expected} | undefined`,
    item: item,
});

export const ipcArray = <S extends type_IpcValueSchema<any>>(item: S): type_IpcValueSchema<InferIpcValueSchema<S>[]> => ({
    kind: "array",
    expected: `Array<${item.expected}>`,
    item: item,
});

export const ipcTuple = <const S extends readonly type_IpcValueSchema<any>[]>(items: S): type_IpcValueSchema<{
    -readonly [K in keyof S]: InferIpcValueSchema<S[K]>;
}> => ({
    kind: "tuple",
    expected: `[${items.map((item) => item.expected).join(", ")}]`,
    items: items,
});

export const ipcRecord = <S extends type_IpcValueSchema<any>>(item: S): type_IpcValueSchema<Record<string, InferIpcValueSchema<S>>> => ({
    kind: "record",
    expected: `Record<string, ${item.expected}>`,
    item: item,
});

export const ipcObject = <const F extends Readonly<Record<string, type_IpcValueSchema<any>>>>(
    fields: F,
): type_IpcValueSchema<InferIpcObjectFields<F>> => ({
    kind: "object",
    expected: `object {${Object.keys(fields).join(", ")}}`,
    fields: fields,
});

export const ipcUnion = <const S extends readonly type_IpcValueSchema<any>[]>(...alternatives: S): type_IpcValueSchema<InferIpcValueSchema<S[number]>> => ({
    kind: "union",
    expected: alternatives.map((alternative) => alternative.expected).join(" | "),
    alternatives: alternatives,
});

export const ipcCustom = <T>(expected: string, validator: (value: unknown) => boolean): type_IpcValueSchema<T> => ({
    kind: "custom",
    expected: expected,
    validator: validator,
});

/**
 * Explicit escape hatch for fields currently declared as `any` or for complex
 * imported library values that do not yet have their own runtime schema.
 */
export const ipcUnknown = <T = unknown>(expected: string = "any value"): type_IpcValueSchema<T> => ({
    kind: "unknown",
    expected: expected,
});

// ---------------------- check of a value ----------------------

type type_IpcValidationError = {
    /** relative to the checked value, such as `rows[0].name`; empty for the value itself */
    path: string;
    expected: string;
    received: string;
};

const describeIpcValue = (value: unknown): string => {
    if (value === null) {
        return "null";
    }
    if (Array.isArray(value)) {
        return "array";
    }
    if (value === undefined) {
        return "undefined";
    }
    return typeof value;
};

const createIpcValidationError = (schema: type_IpcValueSchema, value: unknown): type_IpcValidationError => ({
    path: "",
    expected: schema.expected,
    received: describeIpcValue(value),
});

const joinIpcPath = (parent: string, child: string): string => (
    child === "" || child.startsWith("[") ? parent + child : `${parent}.${child}`
);

/** Report the error of an item under the path of its parent. */
const getIpcItemValidationError = (value: unknown, schema: type_IpcValueSchema, key: string | number): type_IpcValidationError | undefined => {
    const error = getIpcValueValidationError(value, schema);
    return error && { ...error, path: joinIpcPath(typeof key === "number" ? `[${key}]` : key, error.path) };
};

const getIpcValueValidationError = (value: unknown, schema: type_IpcValueSchema): type_IpcValidationError | undefined => {
    switch (schema.kind) {
        case "unknown":
            return undefined;
        case "string":
            return typeof value === "string" ? undefined : createIpcValidationError(schema, value);
        case "number":
            return Number.isFinite(value) ? undefined : createIpcValidationError(schema, value);
        case "boolean":
            return typeof value === "boolean" ? undefined : createIpcValidationError(schema, value);
        case "literal":
            return schema.values?.some((allowedValue) => Object.is(allowedValue, value)) === true
                ? undefined
                : createIpcValidationError(schema, value);
        case "optional":
            return value === undefined ? undefined : getIpcValueValidationError(value, schema.item!);
        case "array": {
            if (!Array.isArray(value)) {
                return createIpcValidationError(schema, value);
            }
            for (let index = 0; index < value.length; index++) {
                const error = getIpcItemValidationError(value[index], schema.item!, index);
                if (error !== undefined) {
                    return error;
                }
            }
            return undefined;
        }
        case "tuple": {
            if (!Array.isArray(value) || value.length !== schema.items?.length) {
                return createIpcValidationError(schema, value);
            }
            for (let index = 0; index < value.length; index++) {
                const error = getIpcItemValidationError(value[index], schema.items[index], index);
                if (error !== undefined) {
                    return error;
                }
            }
            return undefined;
        }
        case "record": {
            if (typeof value !== "object" || value === null || Array.isArray(value)) {
                return createIpcValidationError(schema, value);
            }
            for (const [key, item] of Object.entries(value)) {
                const error = getIpcItemValidationError(item, schema.item!, key);
                if (error !== undefined) {
                    return error;
                }
            }
            return undefined;
        }
        case "object": {
            if (typeof value !== "object" || value === null || Array.isArray(value)) {
                return createIpcValidationError(schema, value);
            }
            const record = value as Record<string, unknown>;
            const fields = schema.fields ?? {};
            for (const [key, fieldSchema] of Object.entries(fields)) {
                const error = getIpcItemValidationError(record[key], fieldSchema, key);
                if (error !== undefined) {
                    return error;
                }
            }
            for (const key of Object.keys(record)) {
                if (!Object.prototype.hasOwnProperty.call(fields, key)) {
                    return { path: key, expected: "no additional field", received: describeIpcValue(record[key]) };
                }
            }
            return undefined;
        }
        case "union": {
            const alternatives = schema.alternatives ?? [];
            return alternatives.some((alternative) => getIpcValueValidationError(value, alternative) === undefined)
                ? undefined
                : createIpcValidationError(schema, value);
        }
        case "custom":
            try {
                return schema.validator?.(value) === true ? undefined : createIpcValidationError(schema, value);
            } catch {
                return createIpcValidationError(schema, value);
            }
    }
};

// ---------------------- check of an event ----------------------

type type_IpcSchemaRegistry = Readonly<Record<string, type_IpcValueSchema<any>>>;

export const hasOwnIpcEvent = (registry: type_IpcSchemaRegistry, eventName: unknown): boolean => (
    typeof eventName === "string" && Object.prototype.hasOwnProperty.call(registry, eventName)
);

export const verifyIpcEvent = (registry: type_IpcSchemaRegistry, eventName: string, data: unknown): void => {
    const error = getIpcItemValidationError(data, registry[eventName], eventName);
    if (error !== undefined) {
        throw new Error(
            `IPC event ${JSON.stringify(eventName)} verification failed at ${JSON.stringify(error.path)}: ` +
            `expected ${error.expected}, got ${error.received}.`
        );
    }
};
