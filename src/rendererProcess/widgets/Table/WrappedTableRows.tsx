import * as React from "react";

// Measure in small blocks so a scroll needs neither a DOM node nor a stored height for every waveform element.
const rowsPerBlock = 24;

/** Wrapped cells give each row its own height. Estimate unseen blocks and measure the rendered ones before paint. */
export function WrappedTableRows({ rowCount, minHeight, drawLine }: {
    rowCount: number;
    minHeight: number;
    drawLine: (row: number) => React.ReactNode;
}) {
    const [, redraw] = React.useReducer(value => value + 1, 0);
    const topRef = React.useRef<HTMLDivElement>(null);
    const scrolledToBottom = React.useRef(false);
    const heights = React.useMemo(() => new Map<number, number>(), [minHeight]);
    const estimate = rowsPerBlock * minHeight;
    const heightOf = (block: number) => heights.get(block) ?? estimate;
    const firstVisibleBlock = () => {
        const grid = topRef.current?.parentElement;
        if (!grid) return 0;
        let offset = grid.scrollTop - (grid.firstElementChild?.clientHeight ?? minHeight);
        let block = 0;
        while ((block + 1) * rowsPerBlock < rowCount && offset >= heightOf(block)) {
            offset -= heightOf(block);
            block++;
        }
        return block;
    };

    // One extra block above and below the visible range. The last block can have fewer rows.
    const first = firstVisibleBlock();
    const start = Math.max(0, first - 1) * rowsPerBlock;
    const viewHeight = Math.max(window.innerHeight, topRef.current?.parentElement?.clientHeight ?? 0);
    const end = Math.min(rowCount, (first + 2 + Math.ceil(viewHeight / estimate)) * rowsPerBlock);
    let before = start * minHeight;
    let after = (rowCount - end) * minHeight;
    for (const [block, height] of heights) {
        if (block * rowsPerBlock < start) before += height - estimate;
        if (block * rowsPerBlock >= end && (block + 1) * rowsPerBlock <= rowCount) after += height - estimate;
    }

    React.useLayoutEffect(() => {
        const grid = topRef.current?.parentElement;
        if (!grid) return;
        for (const block of heights.keys()) {
            if ((block + 1) * rowsPerBlock > rowCount) heights.delete(block);
        }
        let node = topRef.current?.nextElementSibling;
        let adjustment = 0;
        for (let block = start / rowsPerBlock; (block + 1) * rowsPerBlock <= end; block++) {
            const blockStart = node;
            for (let i = 0; i < rowsPerBlock && node; i++) {
                node = node.nextElementSibling;
            }
            if (!(blockStart instanceof HTMLElement && node instanceof HTMLElement)) break;
            // Measure the whole block once in local pixels, even for rotated tables and fractional row heights.
            const height = node.offsetTop - blockStart.offsetTop;
            if (!height) continue;
            // Expanding the buffer above the viewport must not move the rows the operator is reading.
            if (block < first) adjustment += height - heightOf(block);
            heights.set(block, height);
        }
        if (scrolledToBottom.current) {
            // Only honor an explicit scroll to the end. New data must not pull the view down.
            grid.scrollTop = grid.scrollHeight;
            scrolledToBottom.current = false;
        } else if (adjustment) {
            grid.scrollTop += adjustment;
        }
        if (firstVisibleBlock() !== first) redraw();
        const onScroll = () => {
            if (firstVisibleBlock() === first) return;
            scrolledToBottom.current = grid.scrollTop > 0 && grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 1;
            redraw();
        };
        grid.addEventListener("scroll", onScroll, { passive: true });
        return () => grid.removeEventListener("scroll", onScroll);
    });

    React.useEffect(() => {
        const grid = topRef.current?.parentElement;
        if (!grid) return;
        const observer = new ResizeObserver(redraw);
        observer.observe(grid);
        return () => observer.disconnect();
    }, []);

    return <>
        <div ref={topRef} style={{ height: before }} />
        {Array.from({ length: end - start }, (_, index) => drawLine(start + index))}
        <div style={{ height: after }} />
    </>;
}
