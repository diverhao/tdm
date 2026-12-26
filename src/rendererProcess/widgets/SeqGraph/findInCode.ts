const createRegExp = (source: string): RegExp | undefined => {
    try {
        return new RegExp(source, "mi");
    } catch {
        return undefined; // the user's text is not a regular expression
    }
};

/**
 * Find a text in the source code: from startPos to the end, then from the beginning. Upper and lower
 * case letters are the same. <br>
 *
 * A text that the user has typed is searched as it is. Only when the code does not contain it, it is
 * used as a regular expression.
 */
export const findInCode = (code: string, pattern: string | RegExp, startPos: number): { start: number, end: number } | undefined => {
    const regExps = typeof pattern === "string"
        ? [createRegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), createRegExp(pattern)]
        : [createRegExp(pattern.source)];
    for (const regExp of regExps) {
        for (const offset of [startPos, 0]) {
            const match = regExp?.exec(offset === 0 ? code : code.slice(offset));
            if (match) {
                const start = offset + match.index;
                return { start, end: start + match[0].length };
            }
        }
    }
    return undefined;
};
