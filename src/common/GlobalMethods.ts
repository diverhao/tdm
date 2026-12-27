import { v4 as uuidv4 } from "uuid";

// -------------------- color -----------------------

const isRgbaArray = (value: unknown, maxAlpha: number): value is number[] => {
    return Array.isArray(value) && value.length === 4
        && value.every((item, index) => typeof item === "number" && item >= 0 && item <= (index === 3 ? maxAlpha : 255));
};

/**
 * Convert an array of 4 numbers to "rgba()" string representing a color
 * 
 * First 3 numbers in array must be between 0 and 255, last one must be between 0 and 100.
 * Fractional numbers are fine.
 * 
 * fallback to black color if there is anything wrong
 */
export const rgbaArrayToRgbaStr = (rgbaArray: number[]): string => {
    if (!isRgbaArray(rgbaArray, 100)) {
        return "rgba(0,0,0,1)";
    }
    const [r, g, b, a] = rgbaArray;
    return `rgba(${r},${g},${b},${a / 100})`;
};

/**
 * Convert a RGBA string such as "rgba(10, 100, 200, 0.5)" to a 4-number array like [10, 100, 200, 50]
 * 
 * fallback to black color if there is anything wrong
 */
export const rgbaStrToRgbaArray = (rgbaString: string): number[] => {
    const rgbaArray = parseRgbaColor(rgbaString);
    if (rgbaArray === undefined) {
        return [0, 0, 0, 100];
    }
    const [r, g, b, a] = rgbaArray;
    // a plain a * 100 gives 56.99999999999999 for 0.57
    return [r, g, b, Math.round(a * 1e6) / 1e4];
};

const cssNumber = "(\\d*\\.?\\d+(?:e[+-]?\\d+)?)";
const rgbaPattern = new RegExp(`^\\s*rgba\\(\\s*${[cssNumber, cssNumber, cssNumber, cssNumber].join("\\s*,\\s*")}\\s*\\)\\s*$`);

/** @returns red, green and blue from 0 to 255 and alpha from 0 to 1, as CSS reads them. Undefined if it is no rgba() color. */
const parseRgbaColor = (color: string): number[] | undefined => {
    const match = rgbaPattern.exec(color);
    if (match === null) {
        return undefined;
    }
    const [r, g, b, a] = match.slice(1).map(Number);
    // CSS treats an alpha above 1 as 1
    const rgbaArray = [r, g, b, Math.min(a, 1)];
    return isRgbaArray(rgbaArray, 1) ? rgbaArray : undefined;
};

/** Verify if a string represents a valid rgba color, i.e. "rgba(255, 255, 255 ,1)" */
export const isValidRgbaColor = (color: string): boolean => {
    return parseRgbaColor(color) !== undefined;
}

/**
 * Return if the operating system is running in dark mode.
 */
export const isDarkMode = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

/**
 * Predefined random colors
 */
const _RGBA_COLORS: string[] = [
    "rgba(255, 0, 0, 1)",
    "rgba(0, 200, 0, 1)",
    "rgba(0, 0, 255, 1)",
    "rgba(255, 165, 0, 1)",
    "rgba(128, 0, 128, 1)",
    "rgba(0, 206, 209, 1)",
    "rgba(255, 20, 147, 1)",
    "rgba(0, 128, 0, 1)",
    "rgba(255, 215, 0, 1)",
    "rgba(70, 130, 180, 1)",
    "rgba(255, 69, 0, 1)",
    "rgba(0, 255, 127, 1)",
    "rgba(138, 43, 226, 1)",
    "rgba(255, 140, 0, 1)",
    "rgba(30, 144, 255, 1)",
    "rgba(220, 20, 60, 1)",
    "rgba(0, 191, 255, 1)",
    "rgba(50, 205, 50, 1)",
    "rgba(255, 105, 180, 1)",
    "rgba(100, 149, 237, 1)",
    "rgba(255, 99, 71, 1)",
    "rgba(0, 250, 154, 1)",
    "rgba(173, 255, 47, 1)",
    "rgba(255, 0, 255, 1)",
    "rgba(64, 224, 208, 1)",
    "rgba(255, 215, 180, 1)",
    "rgba(0, 128, 128, 1)",
    "rgba(210, 105, 30, 1)",
    "rgba(147, 112, 219, 1)",
    "rgba(255, 160, 122, 1)",
    "rgba(0, 139, 139, 1)",
    "rgba(255, 228, 0, 1)",
    "rgba(127, 255, 0, 1)",
    "rgba(186, 85, 211, 1)",
    "rgba(255, 127, 80, 1)",
    "rgba(32, 178, 170, 1)",
    "rgba(240, 128, 128, 1)",
    "rgba(0, 206, 64, 1)",
    "rgba(255, 182, 193, 1)",
    "rgba(65, 105, 225, 1)",
    "rgba(255, 83, 13, 1)",
    "rgba(0, 168, 107, 1)",
    "rgba(205, 92, 92, 1)",
    "rgba(72, 209, 204, 1)",
    "rgba(255, 218, 185, 1)",
    "rgba(0, 100, 148, 1)",
    "rgba(218, 165, 32, 1)",
    "rgba(152, 251, 152, 1)",
    "rgba(255, 36, 0, 1)",
    "rgba(0, 71, 171, 1)",
];

/**
 * Return a pre-defined color according to the index
 * 
 * There are 50 candidate colors. If the provided index is larger than 50, it returns
 * the modular value.
 */
export const generateRgbaColor = (index: number): string => {
    return _RGBA_COLORS[index % _RGBA_COLORS.length];
};


// --------------------- angle ----------------------

/**
 * Find the angle value from a string like "...(-37.8 deg)...", return the integer, like -38
 * 
 * Fallback to 0 if there is anything wrong
 */
export const parseCSSAngle = (str: string): number => {
    let fallbackAngle = 0;
    // array of string or null
    const angles = str.trim().match(/\(([\s]*)([+-]?)([0-9]+)(\.[0-9]+)?([\s]*)deg([\s]*)\)/g);
    if (angles !== null && angles.length === 1) {
        const angleStr = angles[0].replace("(", "").replace(")", "").replace("deg", "");
        const angle = parseFloat(angleStr);
        if (!isNaN(angle)) {
            return Math.round(angle);
        }
    }
    return fallbackAngle;
};

/**
 * Replace the angle in "...rotate(-38.6 deg)..."
 * 
 * Return the updated angle string. A string without a rotation is replaced as a whole.
 */
export const replaceCSSAngle = (angle: number, str: string): string => {
    const rotation = `rotate(${Math.round(angle)}deg)`;
    const oldRotation = /rotate\([^)]*\)/;
    return oldRotation.test(str) ? str.replace(oldRotation, rotation) : rotation;
};

// ----------------- map, object operations -------------------

/**
 * Insert one or more new entries to the map, after a particular key.
 */
export const insertToMapAfterKey = <K, V>(map: Map<K, V>, afterKey: K, entriesToInsert: [K, V][]) => {
    const newMap = new Map<K, V>();
    for (const [key, value] of map) {
        newMap.set(key, value);
        if (key === afterKey) {
            for (const [insertKey, insertValue] of entriesToInsert) {
                newMap.set(insertKey, insertValue);
            }
        }
    }
    return newMap;
};

/**
 * Move an existing entry of the map in front of another one. Nothing happens if one of the keys is missing.
 */
export const moveMapKeyBefore = <K, V>(map: Map<K, V>, keyToMove: K, beforeKey: K) => {
    if (!map.has(keyToMove) || !map.has(beforeKey) || keyToMove === beforeKey) {
        return;
    }
    const entries = [...map].filter(([key]) => key !== keyToMove);
    entries.splice(entries.findIndex(([key]) => key === beforeKey), 0, [keyToMove, map.get(keyToMove)!]);
    map.clear();
    for (const [key, value] of entries) {
        map.set(key, value);
    }
};

/**
 * Insert a name-value pair to an object at a particular index
 */
export const insertToObjectAtIndex = (obj: Record<string, any>, index: number, propertyName: string, propertyValue: any) => {
    // save keys and values
    const keys = Object.keys(obj);
    const values = Object.values(obj);
    // empty the object
    for (let key of keys) {
        delete obj[key];
    }
    // insert new key and value
    keys.splice(index, 0, propertyName);
    values.splice(index, 0, propertyValue);
    // refill the object
    for (let ii = 0; ii < keys.length; ii++) {
        const key = keys[ii];
        const value = values[ii];
        obj[key] = value;
    }
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
};

const merge = (target: unknown, source: unknown): unknown[] | Record<string, unknown> => {
    if (Array.isArray(target) && Array.isArray(source)) {
        const result = [...target];
        source.forEach((value, index) => result[index] = value);
        return result;
    }

    if (isPlainObject(target) && isPlainObject(source)) {
        const result = { ...target };
        for (const key of Object.keys(source)) {
            const targetChild = target[key];
            const sourceChild = source[key];
            result[key] = isPlainObject(targetChild) && isPlainObject(sourceChild)
                ? merge(targetChild, sourceChild)
                : sourceChild;
        }
        return result;
    }

    throw new TypeError("deepMerge expects two arrays or two plain objects");
};

/**
 * Merge two arrays or two plain objects into a new top-level value.
 *
 * Top-level arrays are merged by index. Objects are merged recursively, while
 * nested arrays and other non-plain-object values from `source` replace the
 * corresponding values in `target`.
 *
 * Set `clone` to `false` for structural sharing of nested values, such as
 * high-frequency DBR updates containing waveform arrays.
 */
export const deepMerge = (target: any, source: any, clone: boolean = true): any => {
    const result = merge(target, source);
    return clone ? structuredClone(result) : result;
};

// -------------------- widget key, URI, and others -------------------------


export const generateWidgetKey = (type: string) => {
    return `${type}_${uuidv4()}`
}

/**
 * Check if a string is a data URI (e.g., data:image/png;base64,...)
 */
export const isDataUri = (str: string): boolean => {
    return str.startsWith('data:');
};


export const isRemotePath = (path: string): boolean => {
    return path.startsWith("http://") || path.startsWith("https://");
};

export function arrayBufferToBase64(buffer: ArrayBuffer) {
    const bytes = new Uint8Array(buffer);
    // a function call takes only a limited number of arguments
    const chunkSize = 32768;
    const chunks: string[] = [];
    for (let start = 0; start < bytes.length; start += chunkSize) {
        chunks.push(String.fromCharCode(...bytes.subarray(start, start + chunkSize)));
    }
    return btoa(chunks.join(""));
}
