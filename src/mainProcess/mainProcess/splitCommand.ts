/**
 * Split a command line into the program and its arguments, without a shell.
 *
 * Text in single or double quotes stays together, the quotes are removed. A backslash is an ordinary
 * character because it is used in Windows paths. A quote that is never closed is also an ordinary character.
 *
 * @example
 * splitCommand(`"/opt/my tools/plot" -t 'Beam current' a.txt`) // ["/opt/my tools/plot", "-t", "Beam current", "a.txt"]
 */
export const splitCommand = (command: string): string[] => {
    const result: string[] = [];
    // undefined between two items, so that "" is kept as an empty argument
    let item: string | undefined = undefined;

    for (let ii = 0; ii < command.length; ii++) {
        const char = command[ii];
        const closingQuote = char === `"` || char === `'` ? command.indexOf(char, ii + 1) : -1;
        if (closingQuote !== -1) {
            item = (item ?? "") + command.substring(ii + 1, closingQuote);
            ii = closingQuote;
        } else if (/\s/.test(char)) {
            if (item !== undefined) {
                result.push(item);
            }
            item = undefined;
        } else {
            item = (item ?? "") + char;
        }
    }

    if (item !== undefined) {
        result.push(item);
    }
    return result;
};
