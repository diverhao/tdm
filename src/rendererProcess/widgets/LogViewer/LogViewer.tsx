import * as GlobalMethods from "../../../common/GlobalMethods";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { copyText } from "../../global/copyText";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { Table } from "../../helperWidgets/Table/Table";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { parseMaxLineNum } from "../PvMonitor/PvMonitorLog";
import { type_logData } from "../../../common/types/IpcEventArgType";
import { defaultLogViewerTdl, type_LogViewer_tdl } from "../../../common/types/type_widget_tdl";
import { EpicsDate } from "../../../common/EpicsDate";

export class LogViewer extends BaseWidget {
    private readonly _table: Table;
    _ElementTableCell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;
    _ElementTableLine: ({ children, additionalStyle, lineIndex }: any) => React.JSX.Element;
    _ElementTableHeaderResizer: ({ columnIndex }: any) => React.JSX.Element;
    _ElementLinesInView: Table["_ElementLinesInView"];

    private _logData: type_logData[] = [];

    private showSettings: boolean = false;

    constructor(widgetTdl: type_LogViewer_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._table = new Table([defaultFontSize * 15, defaultFontSize * 10, defaultFontSize * 10, defaultFontSize * 30], this);
        this._ElementTableCell = this.getTable().getElementTableCell();
        this._ElementTableLine = this.getTable().getElementTableLine();
        this._ElementTableHeaderResizer = this.getTable().getElementTableHeaderResizer();
        this._ElementLinesInView = this.getTable().getElementLinesInView();
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {

        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <>
                    <this._ElementBody></this._ElementBody>
                </>
            </ErrorBoundary>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div
                style={
                    this.getElementBodyRawStyle()
                }
            >
                <this._ElementArea></this._ElementArea>
            </div>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    position: "relative",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    flexDirection: "column",
                    fontSize: `${this.getStyle().fontSize}px`,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementLogViewer></this._ElementLogViewer>
                {this.showSettings ? <this._ElementSettings></this._ElementSettings> : null}
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    _ElementLogViewer = () => {
        // the main process sends its log only while it is shown
        React.useEffect(() => {
            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
            const ipcManager = displayWindowClient.getIpcManager();
            const viewer = { displayWindowId: displayWindowClient.getWindowId(), widgetKey: this.getWidgetKey() };
            ipcManager.sendFromRendererProcess("register-log-viewer", viewer);
            return () => {
                ipcManager.sendFromRendererProcess("unregister-log-viewer", viewer);
            };
        }, [])
        return (
            <div style={{
                display: "inline-flex",
                width: "100%",
                height: "100%",
                flexDirection: "column",
            }}>
                <this._ElementHeader></this._ElementHeader>
                <this._ElementFilters></this._ElementFilters>
                <this._ElementTable></this._ElementTable>
            </div>
        )
    }

    _ElementHeader = () => {
        return (<div style={{
            width: "100%",
            display: "inline-flex",
            flexDirection: "column",
        }}>
            <div style={{ fontSize: 30 }}>
                Log Viewer
            </div>
            <div style={{
                color: "rgba(100, 100, 100, 1)",
                boxSizing: "border-box",
                paddingTop: 20,
                paddingBottom: 20,
            }}>
                {g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode() === "web" ?
                    "The TDM log cannot be viewed in web mode." : "You are viewing the TDM log."}
            </div>
        </div>
        )
    }

    _ElementFilters = () => {
        return (
            <div style={{
                display: "inline-flex",
                flexDirection: "column",
                width: "100%",
                boxSizing: "border-box",
                paddingBottom: 20,
            }}>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    width: "100%",
                    paddingBottom: 8,
                    paddingTop: 5,
                }}>
                    <b>Filters:</b>
                </div>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row-reverse",
                }}
                >
                </div>
            </div >
        )
    }

    _ElementTable = () => {
        const tableRef = React.useRef<HTMLDivElement>(null);

        const [, forceUpdate] = React.useState({});
        this.getTable().updateForceUpdateTableFunc(() => { forceUpdate({}) });

        return (<div
            ref={tableRef}
            style={{
                width: "100%",
                height: "100%",
                fontFamily: defaultFontFamily,
                fontSize: defaultFontSize,
                fontWeight: defaultFontWeight,
                fontStyle: defaultFontStyle,
                display: "inline-flex",
                flexDirection: "column",
                flexWrap: "nowrap",
                justifyContent: "flex-start",
                alignItems: "flex-start",
                overflowY: "scroll",
                overflowX: "scroll",
                border: "solid 1px rgba(0,0,0,1)",
                boxSizing: 'border-box',
                userSelect: "none",
                cursor: "default",
            }}>
            {/* header */}
            <this._ElementTableLine key={`table-header`} additionalStyle={{ width: tableRef.current === null ? "100%" : tableRef.current.scrollWidth }}>
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between", minWidth: this.getAllStyle()["fontSize"] * 15 }}>
                    Time
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={0}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between", width: this.getAllStyle()["fontSize"] * 10 }}>
                    Process
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={1}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={2} additionalStyle={{ justifyContent: "space-between", width: this.getAllStyle()["fontSize"] * 10 }}>
                    Type
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={2}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={3} additionalStyle={{ justifyContent: "space-between" }}>
                    Content
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={3}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
            </this._ElementTableLine>

            {/* data lines */}
            <this._ElementLinesInView
                scrollRef={tableRef}
                lineCount={this.getLogData().length}
                drawLine={this.drawLine}
            ></this._ElementLinesInView>
        </div>
        )
    }

    private drawLine = (lineIndex: number) => {
        const data = this.getLogData()[lineIndex];
        let content = "";
        for (let arg of data["args"]) {
            if (typeof arg === "string") {
                content = content + " " + arg;
            } else {
                content = content + " " + JSON.stringify(arg);
            }
        }
        return (
            <this._ElementTableLine
                key={lineIndex + this.getTable().dataOffset}
                lineIndex={lineIndex}
                additionalStyle={{
                    overflowX: "visible",
                }}
            >
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between", minWidth: this.getAllStyle()["fontSize"] * 15 }}>
                    {EpicsDate.fromUnixTimeMs(data["timeMsSinceEpoch"]).toString()}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between", width: this.getAllStyle()["fontSize"] * 10 }}>
                    {data["profileName"]}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={2} additionalStyle={{ justifyContent: "space-between", width: this.getAllStyle()["fontSize"] * 10 }}>
                    {data["type"]}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={3} additionalStyle={{ justifyContent: "space-between", overflow: "visible" }}>
                    {content}
                </this._ElementTableCell>
            </this._ElementTableLine>
        )
    }

    _ElementSettings = () => {
        const [maxLineNumText, setMaxLineNumText] = React.useState(`${this.getText()["maxLineNum"]}`);

        /** Use the typed limit. Text that is not a valid limit goes back to the present one. */
        const applyMaxLineNum = () => {
            const maxLineNum = parseMaxLineNum(maxLineNumText);
            if (maxLineNum === undefined) {
                setMaxLineNumText(`${this.getText()["maxLineNum"]}`);
                return;
            }
            // we do this only in operating mode, no history recorded
            this.getText()["maxLineNum"] = maxLineNum;
            this.trimLogData(maxLineNum);
        };

        return (
            <div style={{
                width: "100%",
                height: "100%",
                position: "absolute",
                backgroundColor: "rgba(255,255,255,1)",
                boxSizing: "border-box",
                padding: 5,
            }}>
                {/* buffer limit */}
                <form onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    applyMaxLineNum();
                    this.redraw();
                }}>
                    <div
                        style={{
                            paddingBottom: 5,
                            boxSizing: "border-box",
                        }}>
                        Max number of lines:
                    </div>
                    <input
                        style={{
                            borderRadius: 0,
                            border: "solid 1px black",
                            outline: "none",
                            marginBottom: 5,
                        }}
                        type="number"
                        name="maxLineNum"
                        value={maxLineNumText}
                        step="any"
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                            setMaxLineNumText(event.target.value);
                        }}
                        // must use enter or the OK button to change the value
                        onBlur={() => {
                            if (parseMaxLineNum(maxLineNumText) === undefined) {
                                setMaxLineNumText(`${this.getText()["maxLineNum"]}`);
                            }
                        }}
                    />
                </form>

                {/* OK button*/}
                <ElementRectangleButton
                    handleClick={() => {
                        applyMaxLineNum();
                        this.showSettings = false;
                        this.redraw();
                    }}
                >
                    OK
                </ElementRectangleButton>
            </div>
        )
    }

    // -------------------- log data ----------------

    addNewLogData = (data: type_logData[]) => {
        this._logData.push(...data);
        this.trimLogData(this.getAllText()["maxLineNum"]);
        this.redraw();
    }

    /** Remove the oldest entries above the limit. The same entries stay selected. */
    private trimLogData = (maxLineNum: number) => {
        const count = this._logData.length - Math.trunc(maxLineNum);
        if (count > 0) {
            this._logData.splice(0, count);
            this.getTable().dropOldestLines(count);
            this.getTable().dataOffset += count;
        }
    }

    clearLogData = () => {
        this._logData.length = 0;
        this.getTable().clearSelectedLines();
        this.getTable().dataOffset = 0;
    }

    private getSelectedLogData = () => {
        return this.getTable().selectedLines.map((index) => this._logData[index]).filter((data) => data !== undefined);
    }

    private saveToFile = (data: type_logData[]) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("save-data-to-file",
            {
                displayWindowId: displayWindowClient.getWindowId(),
                data: data,
                preferredFileTypes: ["json"],
                fileName: "",
            }
        )
    }

    // -------------------- context menu ----------------

    mouseRightButtonDownContextMenuActions: {
        "Clear data": any,
        "Copy selected data": any,
        "Copy all data": any,
        "Save selected data": any
        "Save all data": any,
        "Unselect data": any,
        "Set buffer limit": any,
    } = {
            "Copy selected data": () => {
                copyText(JSON.stringify(this.getSelectedLogData(), null, 4));
            },
            "Copy all data": () => {
                copyText(JSON.stringify(this.getLogData(), null, 4));
            },
            "Save selected data": () => {
                const data = this.getSelectedLogData();
                if (data.length > 0) {
                    this.saveToFile(data);
                }
            },
            "Save all data": () => {
                this.saveToFile(this.getLogData());
            },
            "Unselect data": () => {
                this.getTable().clearSelectedLines();
                this.redraw();
            },
            "Clear data": () => {
                this.clearLogData();
                this.redraw();
            },
            "Set buffer limit": () => {
                this.showSettings = true;
                this.redraw();
            },
        };

    mouseEventInsideTable = (_pointerX: number, _pointerY: number) => {
        return true;
    }

    // -------------------- helper functions ----------------

    private redraw = () => {
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    }

    getTable = () => {
        return this._table;
    }

    getLogData = () => {
        return this._logData;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_LogViewer_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultLogViewerTdl.type);
        return structuredClone({
            ...defaultLogViewerTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = LogViewer.generateDefaultTdl;

    /** The TDL for a utility window. */
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_LogViewer_tdl => {
        const result = this.generateDefaultTdl();
        result.text = {
            ...result.text,
            ...(utilityOptions as Partial<type_LogViewer_tdl["text"]>),
        };
        return result;
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
    }
}
