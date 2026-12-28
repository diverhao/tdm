import * as GlobalMethods from "../../../common/GlobalMethods";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { Table } from "../../helperWidgets/Table/Table";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { defaultFileConverterTdl, type_FileConverter_tdl } from "../../../common/types/type_widget_tdl";
import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";

export type type_FileConverterData = {
    srcFileName: string,
    destFileName: string,
    status: "success" | "converting" | "failed",
    timeDurationMs: number, // ms
}

export class FileConverter extends BaseWidget {
    // -------------------------------------------

    _table: Table;

    forceUpdateTable: any = undefined;
    // the results come faster than the table can be drawn
    private _tableTimer: ReturnType<typeof setTimeout> | undefined = undefined;

    _ElementTableCell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;
    _ElementTableLine: ({ children, additionalStyle, lineIndex }: any) => React.JSX.Element;
    _ElementTableHeaderResizer: ({ columnIndex }: any) => React.JSX.Element;
    _ElementLinesInView: Table["_ElementLinesInView"];

    data: type_FileConverterData[] = [];

    setStatus: any = undefined;
    timer: any = undefined;
    setTime: any = undefined;
    filterText: string = "";

    constructor(widgetTdl: type_FileConverter_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        // columns: index, source file, destination file, status, time. All of them fit into the window when it is opened.
        this._table = new Table([defaultFontSize * 4, defaultFontSize * 27, defaultFontSize * 27, defaultFontSize * 6, defaultFontSize * 6.5], this);
        this._ElementTableCell = this.getTable().getElementTableCell();
        this._ElementTableLine = this.getTable().getElementTableLine();
        this._ElementLinesInView = this.getTable().getElementLinesInView();
        this._ElementTableHeaderResizer = this.getTable().getElementTableHeaderResizer();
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
                    {this.showSidebar() ? this.getSidebar()?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={{ ...this.getElementBodyRawStyle() }}>
                <this._ElementArea></this._ElementArea>
                {/* <this._BulkAddChannelsPage></this._BulkAddChannelsPage> */}
                {/* <this._ElementSettings></this._ElementSettings> */}
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    // only shows the text, all other style properties are held by upper level _ElementBodyRaw
    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    position: "relative",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    // userSelect: "none",
                    // different from regular widget
                    // overflow: this.getText().overflowVisible ? "visible" : "hidden",
                    // overflow: "scroll",
                    // overflow: "scroll",
                    // overflow: "scroll",
                    flexDirection: "column",
                    // fontSize: "30px",
                    // fontFamily: this.getText().fontFamily,
                    fontSize: `${this.getStyle().fontSize}px`,
                    // fontStyle: this.getText().fontStyle,
                    // contentVisibility: "hidden"
                    // padding: "20px",
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementFileConverter></this._ElementFileConverter>
            </div>
        );
    };

    _ElementFileConverter = () => {
        return <div
            style={{
                display: "inline-flex",
                width: "100%",
                height: "100%",
                flexDirection: "column",
                userSelect: "none",
            }}>
            <this._ElementHeader></this._ElementHeader>
            <this._ElementSrcSelection></this._ElementSrcSelection>
            <this._ElementDestSelection></this._ElementDestSelection>
            <this._ElementFolderRecursionDepth></this._ElementFolderRecursionDepth>
            <this._ElementStartStop></this._ElementStartStop>
            <this._ElementDataTable></this._ElementDataTable>
        </div>
    }

    _ElementStartStop = () => {
        const [status, setStatus] = React.useState<"standby" | "converting">("standby");
        const [time, setTime] = React.useState(0); // second
        const [filterText, setFilterText] = React.useState("");
        this.setTime = setTime;
        this.setStatus = setStatus;
        return (
            <div style={{
                width: "100%",
                boxSizing: "border-box",
                marginTop: 10,
                marginBottom: 10,
                display: "inline-flex",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
            }}>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "flex-start",
                }}>
                    <ElementRectangleButton
                        handleClick={(event) => {
                            event.preventDefault();
                            if (status === "standby") {
                                // clicked Start, tell main process to start the thread
                                const ipcManager = g_widgets1.getRoot().getDisplayWindowClient().getIpcManager();
                                const isSent = ipcManager.sendFromRendererProcess("file-converter-command",
                                    {
                                        command: "start",
                                        src: this.getSrc(),
                                        dest: this.getDest(),
                                        depth: this.getDepth(),
                                        displayWindowId: g_widgets1.getRoot().getDisplayWindowClient().getWindowId(),
                                        widgetKey: this.getWidgetKey(),
                                    }
                                )
                                if (isSent === false) {
                                    ipcManager.showError(["Failed to start the conversion."], ["This window has no connection with TDM main service."]);
                                    return;
                                }
                                setStatus("converting");
                                // clear data, always start from scratch, no resume
                                this.data = [];
                                this.getTable().clearSelectedLines();
                                if (this.forceUpdateTable !== undefined) {
                                    this.forceUpdateTable();
                                }
                                // start timer
                                setTime(0);
                                this.timer = setInterval(() => {
                                    this.setTime((oldValue: number) => {
                                        return oldValue + 1;
                                    });
                                }, 1000);
                                this.addSchedule(this.timer);
                            } else {
                                // clicked Stop, the main process answers that the conversion has finished
                                g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("file-converter-command",
                                    {
                                        command: "stop",
                                        displayWindowId: g_widgets1.getRoot().getDisplayWindowClient().getWindowId(),
                                        widgetKey: this.getWidgetKey(),
                                    }
                                )
                            }
                        }}
                    >
                        {status === "standby" ? "Start" : "Stop"}
                    </ElementRectangleButton>
                    <div style={{
                        marginLeft: 20
                    }}>
                        {status === "standby" ? "" : "Converting ..."}
                    </div>
                    <div style={{
                        marginLeft: 20
                    }}>
                        {time === 0 ? "" : `Elapsed ${time} s`}
                    </div>
                </div>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "flex-end",
                }}>
                    Filter: &nbsp;
                    <form onSubmit={(event) => {
                        event.preventDefault();
                        this.filterText = filterText;
                        if (this.forceUpdateTable) {
                            this.forceUpdateTable();
                        }
                    }}>
                        <input
                            value={filterText}
                            onChange={(event) => {
                                event.preventDefault();
                                const text = event.target.value;
                                setFilterText(text);
                            }}
                            spellCheck={false}
                            style={{
                                outline: "none",
                                borderRadius: 0,
                                border: "solid 1px rgba(0,0,0,1)",
                            }}
                        >
                        </input>
                    </form>
                </div>
            </div>
        )
    }

    /** Whether the name of the original or of the new file has the text of the filter */
    private isShown = ({ srcFileName, destFileName }: type_FileConverterData) => {
        const text = this.getFilterText().toUpperCase();
        return srcFileName.toUpperCase().includes(text) || destFileName.toUpperCase().includes(text);
    }

    _ElementHeader = () => {
        return (
            <div style={{
                width: "100%",
                display: "inline-flex",
                flexDirection: "column",
            }}>
                <div style={{ fontSize: 30 }}>
                    File Converter
                </div>
                <div style={{
                    color: "rgba(100, 100, 100, 1)",
                    boxSizing: "border-box",
                    paddingTop: 20,
                    paddingBottom: 20,
                }}>
                    This tool converts the StripTool (.stp), EDM (.edl), and Phoebus (.bob and .plt) files to TDM (.tdl) files. You can select one file or a folder to convert.
                </div>
            </div>
        )
    }


    setSrc: any;
    setDest: any;
    src: string = "";
    dest: string = "";
    depth: number = 1;
    getSrc = () => {
        return this.src;
    }
    getDest = () => {
        return this.dest;
    }
    getDepth = () => {
        return this.depth;
    }
    _ElementSrcSelection = () => {
        const [src, setSrc] = React.useState("");
        this.setSrc = setSrc;
        return (
            <div
                style={{
                    display: "inline-flex",
                    width: "100%",
                    boxSizing: "border-box",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "flex-start",
                    marginTop: 5,
                    marginBottom: 5,
                }}
            >
                <div style={{ width: 150 }}>
                    Source file or folder:
                </div>
                <form onSubmit={(event) => {
                    event.preventDefault();
                }}
                    style={{ width: "40%" }}
                >
                    <input
                        value={src}
                        onChange={(event) => {
                            event.preventDefault();
                            const text = event.target.value;
                            setSrc(text);
                            this.src = text;
                        }}
                        // readOnly={this.getStatus() === "standby" ? false : true}
                        spellCheck={false}
                        style={{
                            width: "100%",
                            outline: "none",
                            borderRadius: 0,
                            border: "solid 1px rgba(0,0,0,1)",
                        }}
                    >
                    </input>
                </form>
                {g_widgets1.getRoot().getDisplayWindowClient().getOsType() === "linux" ? null :
                    <ElementRectangleButton
                        marginLeft={20}
                        handleClick={(event) => {
                            event.preventDefault();
                            // if (this.getStatus() === "converting") {
                            //     return;
                            // }
                            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                            const displayWindowId = displayWindowClient.getWindowId();
                            displayWindowClient.getIpcManager().sendFromRendererProcess("select-a-file",
                                // they will be bounced back and handled by handleSelectAFile below
                                {
                                    options: {
                                        displayWindowId: displayWindowId,
                                        widgetKey: this.getWidgetKey(),
                                        filterType: "file-converter",
                                        // a dialog of Windows offers either files or folders
                                        properties: displayWindowClient.getOsType() === "win32" ? ["openFile"] : ["openFile", "openDirectory"],
                                        inputType: "src",
                                    }
                                });

                        }}

                    >
                        Select a file or folder
                    </ElementRectangleButton>
                }
            </div >
        )
    }
    _ElementDestSelection = () => {
        const [dest, setDest] = React.useState("");
        this.setDest = setDest;
        return (
            <div
                style={{
                    display: "inline-flex",
                    width: "100%",
                    boxSizing: "border-box",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "flex-start",
                    marginTop: 5,
                    marginBottom: 5,
                }}
            >
                <div style={{ width: 150 }}>
                    Destination folder:
                </div>
                <form onSubmit={(event) => {
                    event.preventDefault();
                }}
                    style={{ width: "40%" }}
                >
                    <input
                        value={dest}
                        onChange={(event) => {
                            event.preventDefault();
                            const text = event.target.value;
                            setDest(text);
                            this.dest = text;
                        }}
                        // readOnly={this.getStatus() === "converting" ? true : false}
                        spellCheck={false}
                        style={{
                            width: "100%",
                            outline: "none",
                            borderRadius: 0,
                            border: "solid 1px rgba(0,0,0,1)",
                        }}
                    >
                    </input>
                </form>
                {g_widgets1.getRoot().getDisplayWindowClient().getOsType() === "linux" ? null :
                    // ! linux cannot properly allow user to select file or folder if "properties" is set
                    // ! meanwhile, if we set properties to "undefined", we can only select file, we cannot
                    // ! select folder. To avoid confusion, let's hide this button
                    <ElementRectangleButton
                        marginLeft={20}
                        handleClick={(event) => {
                            event.preventDefault();
                            // if (this.getStatus() === "converting") {
                            //     return;
                            // }
                            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                            const displayWindowId = displayWindowClient.getWindowId();

                            displayWindowClient.getIpcManager().sendFromRendererProcess("select-a-file",
                                // they will be bounced back and handled by handleSelectAFile below
                                {
                                    options: {
                                        displayWindowId: displayWindowId,
                                        widgetKey: this.getWidgetKey(),
                                        filterType: "file-converter",
                                        properties: ["openDirectory", "createDirectory", "promptToCreate"], // open folder and create directory
                                        inputType: "dest",
                                    }
                                });

                        }}
                    >
                        Select a folder
                    </ElementRectangleButton>
                }
            </div>
        )
    }

    _ElementFolderRecursionDepth = () => {
        const [depth, setDepth] = React.useState(`${this.depth}`);
        return (
            <div
                style={{
                    display: "inline-flex",
                    width: "100%",
                    boxSizing: "border-box",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "flex-start",
                    marginTop: 5,
                    marginBottom: 5,
                }}
            >
                <div style={{ width: 150 }}>
                    Folder recursion depth:
                </div>
                <form onSubmit={(event) => {
                    event.preventDefault();
                }}
                    style={{ width: "40%" }}
                >
                    <input
                        value={depth}
                        onChange={(event) => {
                            event.preventDefault();
                            const text = event.target.value.replace(/\D/g, "");
                            setDepth(text);
                            // the main process does not accept 0
                            this.depth = Number(text);
                        }}
                        spellCheck={false}
                        style={{
                            width: 30,
                            outline: "none",
                            borderRadius: 0,
                            border: "solid 1px rgba(0,0,0,1)",
                        }}
                    >
                    </input>
                </form>
            </div>
        )
    }

    handleSelectAFile = (options: Record<string, any>, fileName: string) => {
        const inputType = options["inputType"] as "src" | "dest" | undefined;
        if (inputType === "src") {
            if (this.setSrc !== undefined) {
                this.setSrc(fileName);
                this.src = fileName;
            }
        } else if (inputType === "dest") {
            if (this.setDest !== undefined) {
                this.setDest(fileName);
                this.dest = fileName;
            }
        }
    }

    handleNewData = (info: IpcMainProcToDispWin["file-converter-command-reply"]) => {
        const { type, srcFileName, destFileName, status, timeDurationMs } = info;
        if (type === "all-file-conversion-finished") {
            this.setStatus("standby");
            clearInterval(this.timer);
            // the file that was being converted when the user has clicked Stop
            for (const data of this.getData()) {
                if (data["status"] === "converting") {
                    data["status"] = "failed";
                }
            }
            this.forceUpdateTable?.();
            return;
        }
        if (srcFileName === undefined || destFileName === undefined) {
            return;
        }
        if (type === "one-file-conversion-started") {
            this.getData().push({ srcFileName, destFileName, status, timeDurationMs: -1 });
        } else {
            const data = this.getData().findLast(data => data["srcFileName"] === srcFileName);
            if (data !== undefined) {
                data["status"] = status;
                data["timeDurationMs"] = timeDurationMs ?? -1;
            }
        }
        this.updateTableSoon();
    }

    private updateTableSoon = () => {
        if (this._tableTimer === undefined) {
            this._tableTimer = setTimeout(() => {
                this._tableTimer = undefined;
                this.forceUpdateTable?.();
            }, 100);
        }
    }

    _ElementDataTable = () => {
        const tableRef = React.useRef<HTMLDivElement>(null);

        const [, forceUpdate] = React.useState({});
        this.forceUpdateTable = () => { forceUpdate({}) };
        this.getTable().updateForceUpdateTableFunc(this.forceUpdateTable);

        const shownLines: number[] = [];
        this.getData().forEach((data, index) => {
            if (this.isShown(data)) {
                shownLines.push(index);
            }
        });

        return (<div
            ref={tableRef}
            style={{
                width: "100%",
                height: "100%",
                fontFamily: defaultFontFamily,
                fontSize: defaultFontSize,
                fontWeight: defaultFontWeight,
                fontStyle: defaultFontStyle,
                // display: this.bottomView === "raw-data" ? "inline-flex" : "none",
                display: "inline-flex",
                flexDirection: "column",
                flexWrap: "nowrap",
                justifyContent: "flex-start",
                alignItems: 'center',
                overflowY: "scroll",
                border: "solid 1px rgba(0,0,0,1)",
            }}>
            {/* header */}
            <this._ElementTableLine key={`table-header`}>
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between" }}>
                    Index
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={0}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between" }}>
                    Source File
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={1}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={2} additionalStyle={{ justifyContent: "space-between" }}>
                    Destination File
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={2}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={3} additionalStyle={{ justifyContent: "space-between" }}>
                    Status
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={3}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={4} additionalStyle={{ justifyContent: "space-between" }}>
                    Time Used
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={4}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
            </this._ElementTableLine>

            {/* data lines */}
            <this._ElementLinesInView
                scrollRef={tableRef}
                lineCount={shownLines.length}
                drawLine={(line) => this.drawLine(shownLines[line])}
            ></this._ElementLinesInView>
        </div>
        )
    }

    private drawLine = (index: number) => {
        const { srcFileName, destFileName, status, timeDurationMs } = this.getData()[index];
        return (
            <this._ElementTableLine key={`${srcFileName}-${index}`} lineIndex={index}>
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between" }}>
                    {index}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between" }}>
                    {srcFileName}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={2} additionalStyle={{ justifyContent: "space-between" }}>
                    <div
                        onMouseDown={(event) => {
                            // the other clicks select lines or open the context menu
                            if (status === "success" && event.button === 0 && !event.shiftKey && !event.ctrlKey) {
                                this.openResult(destFileName);
                            }
                        }}
                        style={{
                            cursor: status === "success" ? "pointer" : "default",
                        }}
                    >
                        {destFileName}
                    </div>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={3} additionalStyle={{ justifyContent: "space-between" }}>
                    {status}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={4} additionalStyle={{ justifyContent: "space-between" }}>
                    {timeDurationMs < 0 ? "" : `${timeDurationMs} ms`}
                </this._ElementTableCell>
            </this._ElementTableLine>
        )
    }

    private openResult = (tdlFileName: string) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
            tdlFileNames: [tdlFileName],
            mode: "operating",
            editable: true,
            // external macros: user-provided and parent display macros
            macros: [],
            windowId: displayWindowClient.getWindowId(),
        })
    }

    getTdlCopy = (newKey: boolean = true): Record<string, any> => {
        const result = super.getTdlCopy(newKey);
        result.channelNames = structuredClone(this.getChannelNamesLevel0());
        return result;
    };

    getData = () => {
        return this.data;
    }

    // concretize abstract method
    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // -------------------- helper functions ----------------

    mouseEventInsideTable = (ponterX: number, pointerY: number) => {
        return true;
    }
    getTable = () => {
        return this._table;
    }

    getFilterText = () => {
        return this.filterText;
    }

    /** The selected lines, without those that the filter hides */
    private getSelectedData = () => {
        return this.getTable().selectedLines.map(index => this.getData()[index]).filter(this.isShown);
    }

    mouseRightButtonDownContextMenuActions: {
        // "Clear data": any,
        "Copy selected data": any,
        "Copy all data": any,
        "Save selected data": any
        "Save all data": any,
        "Unselect data": any,
        // "Set buffer limit": any,
    } = {
            "Copy selected data": () => {
                navigator.clipboard.writeText(JSON.stringify(this.getSelectedData(), null, 4));
            },
            "Copy all data": () => {
                navigator.clipboard.writeText(JSON.stringify(this.getData(), null, 4));
            },
            "Save selected data": () => {
                const result = this.getSelectedData();
                if (result.length < 1) {
                    return;
                }
                const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                const ipcManager = displayWindowClient.getIpcManager();
                const displayWindowId = displayWindowClient.getWindowId();
                ipcManager.sendFromRendererProcess("save-data-to-file",
                    {
                        displayWindowId: displayWindowId,
                        data: result,
                        preferredFileTypes: ["json"],
                        fileName: "",
                    }
                )
            },
            "Save all data": () => {
                const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                const ipcManager = displayWindowClient.getIpcManager();
                const displayWindowId = displayWindowClient.getWindowId();
                ipcManager.sendFromRendererProcess("save-data-to-file",
                    {
                        displayWindowId: displayWindowId,
                        data: this.getData(),
                        preferredFileTypes: ["json"],
                        fileName: "",
                    }
                )
            },
            "Unselect data": () => {
                this.getTable().selectedLines.length = 0;
                g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
                g_flushWidgets();
            },
            // "Clear data": () => {
            //     this.clearData();
            //     g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
            //     g_flushWidgets();
            // },
            // "Set buffer limit": () => {
            //     this.showSettings = true;
            //     g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
            //     g_flushWidgets();
            // },
        };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_FileConverter_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultFileConverterTdl.type);
        return structuredClone({
            ...defaultFileConverterTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = FileConverter.generateDefaultTdl;

    // static method for generating a widget tdl with external PV name
    // not the
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_FileConverter_tdl => {
        const result = this.generateDefaultTdl();
        // result["text"]["EPICS_CA_REPEATER_PORT"] = utilityOptions["EPICS_CA_REPEATER_PORT"];
        return result;
    };

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
    }
}
