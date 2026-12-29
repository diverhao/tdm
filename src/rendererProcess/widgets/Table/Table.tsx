import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { g_widgets1 } from "../../global/GlobalVariables";
import { TableSidebar } from "./TableSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { copyText } from "../../global/copyText";
import { PvaChannel } from "../../channel/PvaChannel";
import { Table as Tab } from "../../helperWidgets/Table/Table"
import { defaultTableTdl, type_Table_tdl } from "../../../common/types/type_widget_tdl";
import { WrappedTableRows } from "./WrappedTableRows";

export class Table extends BaseWidget {

    _tab: Tab;

    _ElementTableCell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;
    _ElementTableLine: ({ children, additionalStyle, lineIndex }: any) => React.JSX.Element;
    _ElementLinesInView: Tab["_ElementLinesInView"];

    constructor(widgetTdl: type_Table_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._tab = new Tab([50, 50, 50], this);
        this._ElementTableCell = this.getTab().getElementTableCell();
        this._ElementTableLine = this.getTab().getElementTableLine();
        this._ElementLinesInView = this.getTab().getElementLinesInView();
    }

    // ------------------------------ life cycle -------------------------------

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        // the table can show another PV now
        this.getTab().clearSelectedLines();
    }

    // ------------------------------ elements ---------------------------------

    // Body + sidebar
    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()} >
                <>
                    {
                        // skip _ElementBody in operating mode
                        // the re-render efficiency can be improved by 10% by doing this
                        // this technique is used on a few most re-rendered widgets, like TextUpdate and TextEntry
                        g_widgets1.isEditing()
                            ?
                            <>
                                <this._ElementBody></this._ElementBody>
                                {this.showSidebar() ? this._sidebar?.getElement() : null}
                            </>
                            :
                            <this._ElementArea></this._ElementArea>

                    }
                </>
            </ErrorBoundary>
        );
    };

    // Text area and resizers
    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={{ ...this.getElementBodyRawStyle() }}>
                <this._ElementArea></this._ElementArea>
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
        const allStyle = this.getAllStyle();
        const allText = this.getAllText();
        let style: React.CSSProperties = {};
        if (g_widgets1.isEditing()) {
            style = {
                display: this.getAllStyle()["display"],
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                userSelect: "none",
                overflow: "hidden",
                whiteSpace: allText.wrapWord ? "normal" : "pre",
                justifyContent: allText.horizontalAlign,
                alignItems: allText.verticalAlign,
                fontFamily: allStyle.fontFamily,
                fontSize: allStyle.fontSize,
                fontStyle: allStyle.fontStyle,
                fontWeight: allStyle.fontWeight,
                outline: this._getElementAreaRawOutlineStyle(),
                color: allStyle["color"],
                opacity: 1,
            } as React.CSSProperties;
        } else {
            style = {
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                userSelect: "none",
                overflow: "hidden",
                whiteSpace: allText.wrapWord ? "normal" : "pre",
                justifyContent: allText.horizontalAlign,
                alignItems: allText.verticalAlign,
                fontFamily: allStyle.fontFamily,
                fontSize: allStyle.fontSize,
                fontStyle: allStyle.fontStyle,
                fontWeight: allStyle.fontWeight,
                ...this.getElementBodyRawStyle(),
                display: this.getAllStyle()["display"],
                backgroundColor: this.getAllText()["invisibleInOperation"] ? "rgba(0,0,0,0)" : this._getElementAreaRawBackgroundStyle(),
                outline: this._getElementAreaRawOutlineStyle(),
                color: this.getAllText()["invisibleInOperation"] === true && !g_widgets1.isEditing() ? "rgba(0,0,0,0)" : this._getElementAreaRawTextStyle(),
            } as React.CSSProperties;
        }

        return (
            <div
                style={style}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementTable></this._ElementTable>
            </div>
        );
    };

    /** The drag follows the table's column axis, including when the table is turned. */
    private _ElementTableHeaderResizer = ({ columnIndex }: { columnIndex: number }) => {
        const drag = React.useRef<{ x: number, y: number, width: number } | undefined>(undefined);
        const angle = GlobalMethods.parseCSSAngle(this.getAllStyle().transform);
        const radians = angle * Math.PI / 180;
        const cursor = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][(Math.round(angle / 45) % 4 + 4) % 4];
        return (
            <div
                style={{ position: "absolute", top: 0, right: 0, height: "100%", width: 3, borderLeft: "1px solid grey", cursor, touchAction: "none" }}
                onPointerDown={event => {
                    const cell = event.currentTarget.parentElement;
                    if (event.button !== 0 || !cell || g_widgets1.isEditing()) return;
                    event.preventDefault();
                    drag.current = { x: event.clientX, y: event.clientY, width: cell.offsetWidth };
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={event => {
                    const start = drag.current;
                    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    const change = (event.clientX - start.x) * Math.cos(radians) + (event.clientY - start.y) * Math.sin(radians);
                    const width = Math.max(defaultFontSize, Math.round(start.width + change));
                    const tab = this.getTab();
                    if (width !== tab.columnWidths[columnIndex]) {
                        tab.columnWidths[columnIndex] = width;
                        tab.forceUpdateTable?.();
                    }
                }}
                onLostPointerCapture={() => { drag.current = undefined; }}
            />
        );
    };

    /** A removed line must stop anchoring a shift-click even if a later sample reuses its index. */
    private pruneSelection = (rowCount: number) => {
        const tab = this.getTab();
        if (tab.selectedLines.some(line => line > rowCount)) {
            tab.selectedLines = tab.selectedLines.filter(line => line <= rowCount);
        }
    };

    _ElementTable = () => {
        const [, forceUpdate] = React.useState({});
        const tab = this.getTab();
        tab.updateForceUpdateTableFunc(() => { forceUpdate({}) });

        // the lines are higher for a large font
        tab.lineHeight = 1.5 * Math.max(defaultFontSize, this.getAllStyle()["fontSize"]);

        const scrollRef = React.useRef<HTMLDivElement>(null);
        const data = this.readData();
        React.useLayoutEffect(() => this.pruneSelection(data?.rowCount ?? 0), [data?.rowCount]);
        if (data === undefined) {
            return (
                <div>
                    No data in table.
                </div>
            )
        }

        const { wrapWord, horizontalAlign, verticalAlign, alarmBackground } = this.getAllText();
        const cellStyle: React.CSSProperties = {
            whiteSpace: wrapWord ? "pre-wrap" : "pre",
            overflowWrap: "anywhere",
            justifyContent: `safe ${horizontalAlign}`,
            alignItems: `safe ${verticalAlign}`,
            textAlign: horizontalAlign === "flex-end" ? "right" : horizontalAlign === "center" ? "center" : "left",
            paddingRight: horizontalAlign === "flex-end" ? 5 : 0,
            ...(wrapWord ? { height: "auto", alignSelf: "stretch" } : {}),
        };
        const headerStyle: React.CSSProperties = { ...cellStyle, position: "relative", paddingRight: horizontalAlign === "flex-end" ? 8 : 4 };
        // Keep the alarm visible through both the alternating stripes and a selected row.
        const hasAlarm = this.calcAlarmColor(alarmBackground, "") !== "";
        const lineStyle = (line: number): React.CSSProperties => ({
            ...(wrapWord ? { height: "auto", maxHeight: "none" } : {}),
            ...(hasAlarm ? {
                backgroundColor: "transparent",
                boxShadow: tab.selectedLines.includes(line) ? `inset 0 0 0 2px ${tab.highlightColor}` : undefined,
            } : {}),
        });
        const drawLine = (row: number) => (
            <this._ElementTableLine key={row + 1} selectable={true} lineIndex={row + 1} additionalStyle={lineStyle(row + 1)}>
                {data.columns.map((column, index) => (
                    <this._ElementTableCell key={index} columnIndex={index} additionalStyle={cellStyle}>
                        {`${column?.[row] ?? ""}`}
                    </this._ElementTableCell>
                ))}
            </this._ElementTableLine>
        );

        return (
            <div
                ref={scrollRef}
                style={{
                    width: "100%",
                    height: "100%",
                    display: "grid",
                    // all lines are as wide as the widest one, so that their color goes to the last column
                    gridTemplateColumns: "minmax(max-content, 1fr)",
                    // Never shrink wrapped rows down to the one-line minimum to fit the viewport.
                    gridAutoRows: wrapWord ? "max-content" : undefined,
                    alignContent: "start",
                    overflow: "auto",
                    overflowAnchor: wrapWord ? "none" : undefined,
                }}
            >
                {/* header row */}
                <this._ElementTableLine selectable={false} lineIndex={0} additionalStyle={lineStyle(0)}>
                    <div style={{
                        width: 3,
                        height: "100%",
                        boxSizing: "border-box",
                    }}>
                    </div>

                    {data.labels.map((label: string | undefined, index: number) => {
                        return (
                            <this._ElementTableCell key={index} columnIndex={index} additionalStyle={headerStyle}>
                                {/* content */}
                                {`${label ?? ""}`}
                                {/* resizer */}
                                <this._ElementTableHeaderResizer columnIndex={index}></this._ElementTableHeaderResizer>
                            </this._ElementTableCell>

                        )
                    })}
                </this._ElementTableLine>
                {/* data rows, the first one is the line below the header */}
                {wrapWord
                    ? <WrappedTableRows rowCount={data.rowCount} minHeight={tab.lineHeight} drawLine={drawLine} />
                    : <this._ElementLinesInView scrollRef={scrollRef} lineCount={data.rowCount} followsEnd={false} drawLine={drawLine} />}
            </div>
        )
    }

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // -------------------- helper functions ----------------

    /**
     * The labels and the columns of the NTTable. The columns can have different lengths, rowCount is the longest one.
     *
     * @returns undefined if there is no data
     */
    private readData = (): { labels: (string | undefined)[], columns: ((number | string | boolean)[] | undefined)[], rowCount: number } | undefined => {
        const channelName = this.getChannelNames()[0];
        if (channelName === undefined) {
            return undefined;
        }
        try {
            const channels = g_widgets1.getChannelsManager();
            const dbrData = channels.getPvaFieldData(channelName);
            if (!dbrData?.value) return undefined;
            const labels = dbrData["labels"];
            const valuesObj = dbrData["value"] as any;
            // The labels are in the order of the type. The data is in the order in which the columns have arrived, and a server
            // may leave out columns that it has not set yet.
            const channel = channels.findChannel(channelName);
            const type = channel instanceof PvaChannel ? channel.getPvaFieldType("value") : undefined;
            const values = Object.keys(type?.fields ?? valuesObj).map(name => valuesObj[name]) as ((number | string | boolean)[] | undefined)[];
            // "labels" and "value" are mandatory fields
            if (Array.isArray(values) === false || Array.isArray(labels) === false) {
                return undefined;
            }
            // no value data
            if (values.length === 0) {
                return undefined;
            }

            let numRows = 0;
            for (const value of values) {
                numRows = Math.max(numRows, value?.length ?? 0);
            }
            return { labels: values.map((_, index) => labels[index]), columns: values, rowCount: numRows };
        } catch (e) {
            return undefined;
        }
    }

    /**
     * Convert NTTable data to an array of array, the first element is an array of strings, which are
     * the labels for each columns; the rest elements are arrays of row data.
     */
    processData = (): (string | boolean | number | undefined)[][] | undefined => {
        const data = this.readData();
        return data && [
            data.labels,
            ...Array.from({ length: data.rowCount }, (_, row) => data.columns.map(column => column?.[row])),
        ];
    }

    // -------------------- context menu ----------------

    mouseEventInsideTable = (_pointerX: number, _pointerY: number) => {
        return true;
    }

    mouseRightButtonDownContextMenuActions: {
        "Copy selected data": any,
    } = {
            "Copy selected data": () => {
                const result: string[] = [];
                const allData = this.processData();
                if (allData !== undefined) {
                    this.pruneSelection(allData.length - 1);
                    for (const index of this.getTab().selectedLines) {
                        // the table may have become shorter since the selection
                        const rowData = allData[index];
                        if (rowData !== undefined) {
                            result.push(rowData.join(" "));
                        }
                    }
                    void copyText(JSON.stringify(result, null, 4));
                }
            },
        };

    // --------------------- getters -------------------------

    getTab = () => {
        return this._tab;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Table_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultTableTdl.type);
        return structuredClone({
            ...defaultTableTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl = Table.generateDefaultTdl;

    // --------------------- sidebar --------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new TableSidebar(this);
        }
    }
}
