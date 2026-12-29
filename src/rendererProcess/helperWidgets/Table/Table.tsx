import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../../widgets/BaseWidget/BaseWidget";
import { g_flushWidgets } from "../Root/Root";

// lines that a long table draws above and below the ones in view, so that scrolling does not show empty space
const extraLineCount = 50;

// No column is wide enough for more characters. The page would need long to lay out the whole text of a large waveform.
const maxShownLength = 5000;

/**
 * General table for PvTable, CaSnooper, Casw and more
 * To use its elements, we need to define local variables
 *
 *   _ElementTableCell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;
 *   _ElementTableLine: ({ children, additionalStyle, lineIndex }: any) => React.JSX.Element;
 *   _ElementTableHeaderResizer: ({ columnIndex }: any) => React.JSX.Element;
 *   _ElementTableLineMemo: React.MemoExoticComponent<(input: any) => React.JSX.Element>;
 *
 */
export class Table {
    lineHeight = defaultFontSize * 1.5;
    highlightColor = "rgba(188,215,251,1)";
    columnWidths: number[] = [];
    // the column whose border is being dragged, with the pointer position and the width at the start
    resizingColumnIndex: number = -1;
    resizeStartX: number = 0;
    resizeStartWidth: number = 0;
    forceUpdateTable: any = undefined;
    // the lines that a table with _ElementTableLineMemo draws again, normally the ones in view
    toBeUpdatedLineIndices: number[] = [];
    selectedLines: number[] = [];
    // A filtered table keeps the original line indices, so a range can have gaps.
    isLineShown?: (line: number) => boolean;
    // number of lines dropped at the front, for a table whose stripes move together with the lines
    dataOffset: number = 0;
    _mainWidget: BaseWidget;

    constructor(initColumnwidths: number[], mainWidget: BaseWidget) {
        this.columnWidths = structuredClone(initColumnwidths);
        this._mainWidget = mainWidget;
        // the widget can be removed while a column is dragged
        mainWidget.addCleanup(() => this.cancelResizeTableColumn());
    }

    /** A column that was added later has a default width until it is dragged. */
    private getColumnWidth = (columnIndex: number): number => {
        return this.columnWidths[columnIndex] ?? defaultFontSize * 5;
    }

    // -------------------------- selection -------------------------------

    /**
     * Keep the same data selected after the oldest lines were removed from the data
     */
    dropOldestLines = (count: number) => {
        const selectedLines = this.selectedLines.map(line => line - count).filter(line => line >= 0);
        this.setSelectedLines(selectedLines);
    }

    clearSelectedLines = () => {
        this.selectedLines.length = 0;
    }

    private setSelectedLines = (lines: number[]) => {
        this.selectedLines.length = 0;
        for (const line of lines) {
            this.selectedLines.push(line);
        }
    }

    /**
     * Mouse down on a data line: ctrl adds or removes the line, shift selects a range,
     * a plain click selects only this line.
     */
    private selectOnMouseDown = (event: React.MouseEvent, lineIndex: number) => {
        const previouslySelectedLines = [...this.selectedLines];
        const isSelected = previouslySelectedLines.includes(lineIndex);

        if (event.ctrlKey) {
            this.setSelectedLines(isSelected ? previouslySelectedLines.filter(line => line !== lineIndex) : [...previouslySelectedLines, lineIndex]);
        } else if (event.shiftKey && previouslySelectedLines.length > 0) {
            // from the first selected line to this line, or from the last one if this line is above the selection
            const first = previouslySelectedLines.reduce((a, b) => Math.min(a, b));
            const last = previouslySelectedLines.reduce((a, b) => Math.max(a, b));
            const start = Math.min(lineIndex, first);
            const end = lineIndex < first ? last : lineIndex;
            const range = Array.from({ length: end - start + 1 }, (_, ii) => start + ii);
            this.setSelectedLines(this.isLineShown ? range.filter(this.isLineShown) : range);
        } else if (event.button === 2 && isSelected) {
            // the context menu works on all selected lines
            return;
        } else {
            this.setSelectedLines([lineIndex]);
        }

        g_widgets1.addToForceUpdateWidgets(this.getMainWidget().getWidgetKey());
        g_flushWidgets();
    }

    // -------------------------- elements --------------------------------

    _ElementTableLine = ({ children, additionalStyle, lineIndex, selectable }: any) => {
        if (additionalStyle === undefined) {
            additionalStyle = {};
        }
        // header line
        if (lineIndex === undefined) {
            lineIndex = -1;
        }
        const dataOffset = this.dataOffset;
        const backgroundColorIndex = lineIndex === -1 ? -1 : lineIndex + dataOffset;
        return (
            <div
                style={{
                    width: "100%",
                    height: this.lineHeight,
                    minHeight: this.lineHeight,
                    maxHeight: this.lineHeight,
                    backgroundColor: this.selectedLines.includes(lineIndex) ? this.highlightColor : backgroundColorIndex % 2 === 0 ? "rgba(230, 230, 230, 1)" : "rgba(230, 230, 230, 0)",
                    display: 'inline-flex',
                    flexDirection: "row",
                    flexWrap: "nowrap",
                    justifyContent: "flex-start",
                    alignItems: 'center',
                    boxSizing: "border-box",
                    ...additionalStyle
                }}
                onMouseDown={(event) => {
                    if (selectable === false) {
                        return;
                    }
                    event.preventDefault();
                    if ((event.button !== 0 && event.button !== 2) || g_widgets1.isEditing()) {
                        return;
                    }
                    // the line has moved up if older lines were dropped after it was drawn,
                    // the header line (-1) cannot be selected
                    const currentLineIndex = lineIndex - (this.dataOffset - dataOffset);
                    if (currentLineIndex >= 0) {
                        this.selectOnMouseDown(event, currentLineIndex);
                    }
                }}
            >
                {children}
            </div>
        )
    }

    _ElementTableLineMemo = React.memo(this._ElementTableLine, (_prevProps: any, newProps: any) => {
        return !this.toBeUpdatedLineIndices.includes(newProps.lineIndex);
    });

    /**
     * The data lines of a long table. Only the lines in view and some around them are in
     * the page, empty space stands for the others.
     *
     * `scrollRef` is the element that scrolls. When its end is in view, it stays in view
     * while lines are added. A table that was hidden is shown with its end in view. This is
     * for a log, a table without `followsEnd` keeps its place.
     */
    _ElementLinesInView = ({ scrollRef, lineCount, drawLine, followsEnd = true }: {
        scrollRef: React.RefObject<HTMLDivElement | null>,
        lineCount: number,
        drawLine: (line: number) => React.ReactNode,
        followsEnd?: boolean,
    }) => {
        const [, forceUpdate] = React.useState({});
        const scrollElement = scrollRef.current;
        const scrollTop = scrollElement?.scrollTop ?? 0;
        const isAtEnd = followsEnd && scrollElement !== null && scrollElement.scrollHeight - scrollTop - scrollElement.clientHeight < 5;

        // the height of a hidden table is not known, the window height is enough for it
        const viewLineCount = Math.ceil(Math.max(window.innerHeight, scrollElement?.clientHeight ?? 0) / this.lineHeight);
        const firstLineInView = isAtEnd ? lineCount - viewLineCount : Math.floor(scrollTop / this.lineHeight);
        const start = Math.min(Math.max(0, firstLineInView - extraLineCount), lineCount);
        const end = Math.min(firstLineInView + viewLineCount + extraLineCount, lineCount);
        const drawnLines = React.useRef({ start, end, lineCount });
        drawnLines.current = { start, end, lineCount };

        const redrawIfNeeded = () => {
            const element = scrollRef.current;
            // nothing is in view while the table is hidden, for example on a closed tab
            if (element === null || element.clientHeight === 0) {
                return;
            }
            const drawn = drawnLines.current;
            const first = Math.floor(element.scrollTop / this.lineHeight) - extraLineCount / 2;
            const last = Math.ceil((element.scrollTop + element.clientHeight) / this.lineHeight) + extraLineCount / 2;
            if ((first < drawn.start && drawn.start > 0) || (last > drawn.end && drawn.end < drawn.lineCount)) {
                forceUpdate({});
            }
        };

        React.useLayoutEffect(() => {
            if (isAtEnd) {
                scrollElement.scrollTop = scrollElement.scrollHeight;
            }
            redrawIfNeeded();
        });

        React.useEffect(() => {
            const element = scrollRef.current;
            element?.addEventListener("scroll", redrawIfNeeded, { passive: true });
            window.addEventListener("resize", redrawIfNeeded);
            return () => {
                element?.removeEventListener("scroll", redrawIfNeeded);
                window.removeEventListener("resize", redrawIfNeeded);
            };
        }, []);

        return (
            <>
                <div style={{ height: start * this.lineHeight, flexShrink: 0 }}></div>
                {Array.from({ length: end - start }, (_, ii) => drawLine(start + ii))}
                <div style={{ height: (lineCount - end) * this.lineHeight, flexShrink: 0 }}></div>
            </>
        );
    }

    _ElementTableCell = ({ children, columnIndex, additionalStyle }: any) => {
        if (additionalStyle === undefined) {
            additionalStyle = {};
        }

        return (
            <div style={{
                height: "100%",
                maxWidth: this.getColumnWidth(columnIndex),
                minWidth: this.getColumnWidth(columnIndex),
                backgroundColor: "rgba(255,0,255,0)",
                display: 'inline-flex',
                flexDirection: "row",
                flexWrap: "nowrap",
                justifyContent: "flex-start",
                alignItems: 'center',
                boxSizing: "border-box",
                paddingLeft: 5,
                whiteSpace: "nowrap",
                overflow: "hidden",
                ...additionalStyle
            }}>
                {typeof children === "string" ? children.slice(0, maxShownLength) : children}
            </div>
        )
    }

    _ElementTableHeaderResizer = ({ columnIndex }: any) => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        return (
            <div
                ref={elementRef}
                style={{
                    height: "100%",
                    // fix number
                    width: 3,
                    // it stays at the end of the column when the text in front of it is too long
                    flexShrink: 0,
                    position: "sticky",
                    right: 0,
                    backgroundColor: "rgba(255, 255, 255, 0)",
                    borderLeft: "1px solid grey"
                }}
                onMouseEnter={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["cursor"] = "ew-resize";
                    }
                }}
                onMouseLeave={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["cursor"] = "default";
                    }
                }}
                onMouseDown={(event: React.MouseEvent) => {
                    event.preventDefault();
                    if (event.button !== 0) {
                        // the menu of the right button takes the mouse up event that ends the drag
                        return;
                    }
                    this.resizingColumnIndex = columnIndex;
                    this.resizeStartX = event.clientX;
                    this.resizeStartWidth = this.getColumnWidth(columnIndex);
                    window.addEventListener("mousemove", this.resizeTableColumn);
                    window.addEventListener("mouseup", this.cancelResizeTableColumn);
                    window.addEventListener("blur", this.cancelResizeTableColumn);
                }}
            >
            </div>
        )
    }

    // ------------------------- column width ------------------------------

    resizeTableColumn = (event: MouseEvent) => {
        // a narrower column would hide the handle that makes it wider again
        const width = Math.max(defaultFontSize, this.resizeStartWidth + event.clientX - this.resizeStartX);
        this.columnWidths[this.resizingColumnIndex] = width;
        if (this.forceUpdateTable !== undefined) {
            this.forceUpdateTable();
        }
    }

    cancelResizeTableColumn = () => {
        this.resizingColumnIndex = -1;
        window.removeEventListener("mousemove", this.resizeTableColumn);
        window.removeEventListener("mouseup", this.cancelResizeTableColumn);
        window.removeEventListener("blur", this.cancelResizeTableColumn);
    }

    // ----------------------- getters and setters --------------------------

    getElementTableLine = () => {
        return this._ElementTableLine;
    }

    getElementTableLineMemo = () => {
        return this._ElementTableLineMemo;
    }

    getElementLinesInView = () => {
        return this._ElementLinesInView;
    }

    getElementTableCell = () => {
        return this._ElementTableCell;
    }

    getElementTableHeaderResizer = () => {
        return this._ElementTableHeaderResizer;
    }

    updateForceUpdateTableFunc = (forceUpdateTable: any) => {
        this.forceUpdateTable = forceUpdateTable;
    }

    getMainWidget = () => {
        return this._mainWidget;
    }
}
