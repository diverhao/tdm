import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { g_widgets1 } from "../../global/GlobalVariables";
import { TableSidebar } from "./TableSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { Log } from "../../../common/Log";
import { Table as Tab } from "../../helperWidgets/Table/Table"
import { defaultTableTdl, type_Table_tdl } from "../../../common/types/type_widget_tdl";

export class Table extends BaseWidget {

    _tab: Tab;

    _ElementTableCell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;
    _ElementTableLine: ({ children, additionalStyle, lineIndex }: any) => React.JSX.Element;
    _ElementTableHeaderResizer: ({ columnIndex }: any) => React.JSX.Element;

    constructor(widgetTdl: type_Table_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._tab = new Tab([50, 50, 50], this);
        this._ElementTableCell = this.getTab().getElementTableCell();
        this._ElementTableLine = this.getTab().getElementTableLine();
        this._ElementTableHeaderResizer = this.getTab().getElementTableHeaderResizer();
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

    _ElementTable = () => {
        const [, forceUpdate] = React.useState({});
        this.getTab().updateForceUpdateTableFunc(() => { forceUpdate({}) });

        // the lines are higher for a large font
        this.getTab().lineHeight = 1.5 * Math.max(defaultFontSize, this.getAllStyle()["fontSize"]);

        const data = this.processData();
        if (data === undefined) {
            return (
                <div>
                    No data in table.
                </div>
            )
        }

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    display: "grid",
                    // all lines are as wide as the widest one, so that their color goes to the last column
                    gridTemplateColumns: "minmax(max-content, 1fr)",
                    alignContent: "start",
                    overflow: "auto",
                }}
            >
                {/* header row */}
                {data.map((rowData: (string | number | boolean | undefined)[], index: number) => {
                    if (index === 0) {
                        return (
                            <this._ElementTableLine selectable={false} lineIndex={index}>
                                <div style={{
                                    width: 3,
                                    height: "100%",
                                    boxSizing: "border-box",
                                }}>
                                </div>

                                {rowData.map((label: string | number | boolean | undefined, index1: number) => {
                                    return (
                                        <this._ElementTableCell columnIndex={index1} additionalStyle={{ justifyContent: "space-between" }}>
                                            {/* content */}
                                            {`${label ?? ""}`}
                                            {/* resizer */}
                                            <this._ElementTableHeaderResizer columnIndex={index1}></this._ElementTableHeaderResizer>
                                        </this._ElementTableCell>

                                    )
                                })}
                            </this._ElementTableLine>
                        )
                    } else {
                        return (
                            <this._ElementTableLine selectable={true} lineIndex={index}>
                                {rowData.map((cellData: string | number | boolean | undefined, index1: number) => {
                                    return (
                                        <this._ElementTableCell columnIndex={index1} additionalStyle={{ justifyContent: "space-between" }}>
                                            {`${cellData ?? ""}`}
                                        </this._ElementTableCell>
                                    )
                                })}
                            </this._ElementTableLine>
                        )
                    }
                }
                )
                }
            </div>
        )
    }

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // -------------------- helper functions ----------------

    /**
     * Convert NTTable data to an array of array, the first element is an array of strings, which are
     * the labels for each columns; the rest elements are arrays of row data.
     */
    processData = () => {
        const result: (string | boolean | number | undefined)[][] = []
        const channelName = this.getChannelNames()[0];
        if (channelName === undefined) {
            return undefined;
        }
        try {
            const dbrData = g_widgets1.getChannelsManager().getPvaFieldData(channelName);
            if (!dbrData?.value) return undefined;
            const labels = dbrData["labels"];
            const valuesObj = dbrData["value"] as any;
            const values = Object.values(valuesObj) as (number | string | boolean)[][];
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
            const numCols = values.length;

            // first array in result is label
            const tmp: (string | undefined)[] = [];
            for (let ii = 0; ii < numCols; ii++) {
                tmp.push(labels[ii]);
            }
            result.push(tmp);

            // rest arrays are row data
            for (let ii = 0; ii < numRows; ii++) {
                const tmp: (number | string | boolean | undefined)[] = [];
                for (const value of values) {
                    tmp.push(value?.[ii]);
                }
                result.push(tmp);
            }

            return result;
        } catch (e) {
            return undefined;
        }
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
                    for (const index of this.getTab().selectedLines) {
                        // the table may have become shorter since the selection
                        const rowData = allData[index];
                        if (rowData !== undefined) {
                            result.push(rowData.join(" "));
                        }
                    }
                    navigator.clipboard.writeText(JSON.stringify(result, null, 4)).catch(Log.error);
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
