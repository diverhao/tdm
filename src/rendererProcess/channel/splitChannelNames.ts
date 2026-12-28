/**
 * Split a list of channel names at separators that are not part of a name.
 *
 * A separator inside brackets, parentheses or quotes belongs to the name, and so do the spaces around the
 * "=" and after the ":" of a local or global channel, as in `loc://state: ["OFF", "ON"] = 1`. The braces of a
 * filter after a field name count as brackets, too: `A.VAL{"dbnd": {"abs": 1}}`. A quote after a backslash belongs to the
 * quoted text. A line break always ends a name.
 *
 * @param separator Matches one separating character.
 * @returns the trimmed names, without empty ones
 */
export function splitChannelNames(text: string, separator: RegExp = /[,|\s]/): string[] {
    return text.split("\n").flatMap(line => splitLine(line, separator));
}

/** The end of a name that is followed by a filter: "." with an optional field, "$" and array range. */
const beforeFilter = /\.\w*\$?(\[[^\]"']*\])?$/;

function splitLine(line: string, separator: RegExp): string[] {
    const parts = [""];
    let depth = 0;
    let filterDepth = 0;
    let insideQuotes = false;
    let isEscaped = false;
    for (const character of line) {
        if (depth === 0 && filterDepth === 0 && !insideQuotes && separator.test(character)) {
            parts.push("");
            continue;
        }
        // other braces are a part of the name
        if (!insideQuotes && character === "{" && (filterDepth > 0 || beforeFilter.test(parts[parts.length - 1]))) {
            filterDepth++;
        }
        parts[parts.length - 1] += character;
        if (isEscaped) {
            isEscaped = false;
        } else if (insideQuotes && character === "\\") {
            isEscaped = true;
        } else if (character === `"`) {
            insideQuotes = !insideQuotes;
        } else if (!insideQuotes && "[(".includes(character)) {
            depth++;
        } else if (!insideQuotes && "])".includes(character)) {
            depth = Math.max(0, depth - 1);
        } else if (!insideQuotes && character === "}") {
            filterDepth = Math.max(0, filterDepth - 1);
        }
    }

    const names: string[] = [];
    for (const part of parts.map(part => part.trim()).filter(part => part !== "")) {
        const previous = names[names.length - 1];
        if (previous !== undefined && continuesDeclaration(previous, part)) {
            names[names.length - 1] = `${previous} ${part}`;
        } else {
            names.push(part);
        }
    }
    return names;
}

/** Whether the part belongs to the declaration of the local or global channel before it. */
function continuesDeclaration(previous: string, part: string): boolean {
    return /^(loc|glb):\/\//.test(previous)
        && (part.startsWith("=") || previous.endsWith("=") || (previous.endsWith(":") && part.startsWith("[")));
}
