/** Line numbers from start (included) to end (not included). */
export type type_lineRange = { start: number; end: number };

/**
 * The lines of a table that can be seen in its scrolling area. Lines that are visible in part count.
 *
 * @param scrollTop how far the area is scrolled down
 * @param areaHeight visible height of the area
 * @param linesTop distance from the top of the scrolled content to the first line
 */
export function calcVisibleLines(scrollTop: number, areaHeight: number, linesTop: number, lineHeight: number, lineCount: number): type_lineRange {
    const clamp = (line: number) => Math.min(Math.max(line, 0), lineCount);
    return {
        start: clamp(Math.floor((scrollTop - linesTop) / lineHeight)),
        end: clamp(Math.ceil((scrollTop + areaHeight - linesTop) / lineHeight)),
    };
}
