import * as GlobalMethods from "../../../common/GlobalMethods";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import * as React from "react";
import { g_widgets1, lastSecondCountChannelName } from "../../global/GlobalVariables";
import { copyText } from "../../global/copyText";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { PacketBuffer } from "../../helperWidgets/PacketBuffer/PacketBuffer";
import { Table } from "../../helperWidgets/Table/Table";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { Log } from "../../../common/Log";
import { drawInputLine, drawPlotArea, drawViewButtons, movePlotIntoTool, resizePlot } from "../CaSnooper/packetTool";
import { defaultCaswTdl, type_Casw_tdl } from "../../../common/types/type_widget_tdl";
import { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { EpicsDate } from "../../../common/EpicsDate";

type type_CaProtoRsrvIsUpData = {
    msSinceEpoch: number,
    channelName: string,
    ip: string, // source IP address
    port: number, // source port
}

type type_Casw_view = "raw-data" | "stats" | "counts-src-ip" | "counts-tcp-client";

/** The views below the settings and the titles of their buttons. */
const views: [type_Casw_view, string][] = [
    ["raw-data", "Data"],
    ["stats", "Plot"],
    ["counts-src-ip", "Source IP counts"],
    ["counts-tcp-client", "TCP client counts"],
];

export class Casw extends BaseWidget {

    _table: Table;
    _packets = new PacketBuffer<type_CaProtoRsrvIsUpData>();
    // packets that are not in the buffer yet, they are added and shown together
    _newPackets: type_CaProtoRsrvIsUpData[] = [];
    _newPacketsTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    bufferSize: number = 10000;
    readonly maxBufferSize: number = 100000;

    statsNsec: number = 10; // counts in last N seconds

    bottomView: type_Casw_view = "raw-data";

    lastSecondCount = 0;

    _ElementTableCell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;
    _ElementTableLine: ({ children, additionalStyle, lineIndex }: any) => React.JSX.Element;
    _ElementTableHeaderResizer: ({ columnIndex }: any) => React.JSX.Element;

    tableRef: React.RefObject<HTMLDivElement | null> | undefined = undefined;

    filteredPort = "";
    filteredIp = "";

    DataViewerMoved: boolean = false;

    // whether this widget has asked for the packets
    isCapturing: boolean = false;

    constructor(widgetTdl: type_Casw_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        // columns: index, ms since epoch, ip, port
        this._table = new Table([defaultFontSize * 4, defaultFontSize * 16, defaultFontSize * 20, defaultFontSize * 10], this);
        this._ElementTableCell = this.getTable().getElementTableCell();
        this._ElementTableLine = this.getTable().getElementTableLine();
        this._ElementTableHeaderResizer = this.getTable().getElementTableHeaderResizer();

        this.addSchedule(setInterval(this.handleSecondPassed, 1000));
        this.addCleanup(() => {
            if (this.isCapturing) {
                this.stopCaswServer();
            }
        });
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
                {this.showResizers() ? <this._ElementResizer /> : null}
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
                <this._ElementCasw></this._ElementCasw>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    _ElementCasw = () => {
        React.useEffect(() => {
            if (this.DataViewerMoved === false) {
                this.DataViewerMoved = movePlotIntoTool();
            }
            window.addEventListener("resize", this.resizeDataViewer);
            return () => {
                window.removeEventListener("resize", this.resizeDataViewer);
                clearTimeout(this._newPacketsTimer);
                this._newPacketsTimer = undefined;
            };
        }, [])

        // the new view must be in the page before its size is measured
        React.useEffect(() => {
            this.resizeDataViewer();
        }, [this.bottomView])

        return <div
            style={{
                display: "inline-flex",
                width: "100%",
                height: "100%",
                flexDirection: "column",
                userSelect: "none",
            }}>
            <this._ElementHeader></this._ElementHeader>
            <this._ElementSettings></this._ElementSettings>
            {this.isCountsView() ? <this._ElementCounts></this._ElementCounts> : null}
            <this._ElementDataTable></this._ElementDataTable>
            {drawPlotArea(this.bottomView === "stats")}
        </div>
    }

    _ElementHeader = () => {
        return (
            <div style={{
                width: "100%",
                display: "inline-flex",
                flexDirection: "column",
            }}>
                <div style={{ fontSize: 30 }}>
                    Channel Access Server Watcher
                </div>
                <div style={{
                    color: "rgba(100, 100, 100, 1)",
                    boxSizing: "border-box",
                    paddingTop: 20,
                    paddingBottom: 2,
                }}>
                    The CASW is listening to UDP port {this.getAllText()["EPICS_CA_REPEATER_PORT"]} for any package that has a 0x000D header (CA_PROTO_RSRV_IS_UP), aka beacon.
                    See <a href={"https://docs.epics-controls.org/en/latest/internal/ca_protocol.html"} target="_blank">Channel Access Protocol Specification </a>
                    for the details.
                </div>
                <div style={{
                    color: "rgba(255, 0, 0, 1)",
                    boxSizing: "border-box",
                    paddingTop: 2,
                    paddingBottom: 20,
                }}>
                    Note: This tool captures and shows all EPICS server beacons sent to port {this.getAllText()["EPICS_CA_REPEATER_PORT"]} on this computer.
                    It is different from the casw tool that comes with the EPICS base, which only shows the beacon anomalies.
                </div>
            </div>
        )
    }

    _ElementSettings = () => {
        const [bufferSize, setBufferSize] = React.useState(`${this.bufferSize}`);
        const [statsNsec, setStatsNsec] = React.useState(`${this.statsNsec}`);

        return (
            <div style={{
                display: "inline-flex",
                flexDirection: "column",
                width: "100%",
                boxSizing: "border-box",
                paddingBottom: 0,
                paddingTop: 5,
            }}>
                {drawInputLine({
                    label: "Number of entries:",
                    value: bufferSize,
                    setValue: setBufferSize,
                    applyValue: () => {
                        const bufferSizeInt = parseInt(bufferSize);
                        if (!isNaN(bufferSizeInt) && bufferSizeInt > 10 && bufferSizeInt <= this.maxBufferSize) {
                            this.bufferSize = bufferSizeInt;
                            this.showNewPackets();
                        }
                        setBufferSize(`${this.bufferSize}`);
                    },
                    note: "\u00A0(Maximum 100,000)",
                })}
                {drawInputLine({
                    label: "Count last N seconds:",
                    value: statsNsec,
                    setValue: setStatsNsec,
                    applyValue: () => {
                        const statsNsecInt = parseInt(statsNsec);
                        if (!isNaN(statsNsecInt) && statsNsecInt > 1) {
                            this.statsNsec = statsNsecInt;
                        }
                        setStatsNsec(`${this.statsNsec}`);
                        this.redraw();
                    },
                    note: "\u00A0seconds",
                })}

                {/* filters for table */}
                <this._ElementFilters></this._ElementFilters>

                {drawViewButtons(views, this.bottomView, (view) => {
                    this.bottomView = view;
                    this.redraw();
                })}
            </div >
        )
    }

    _ElementFilters = () => {
        const [filteredIp, setFilteredIp] = React.useState(this.filteredIp);
        const [filteredPort, setFilteredPort] = React.useState(this.filteredPort);
        return (
            <div style={{
                display: "inline-flex",
                flexDirection: "column",
                width: "100%",
                boxSizing: "border-box",
                paddingBottom: 10,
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
                {drawInputLine({
                    label: "IP:",
                    value: filteredIp,
                    setValue: setFilteredIp,
                    applyValue: () => {
                        this.filteredIp = filteredIp;
                        this.applyFilter();
                    },
                })}
                {drawInputLine({
                    label: "Port:",
                    value: filteredPort,
                    setValue: setFilteredPort,
                    applyValue: () => {
                        this.filteredPort = filteredPort;
                        this.applyFilter();
                    },
                })}
            </div >
        )
    }

    _ElementCounts = () => {
        const style = {
            width: "100%",
            userSelect: "text",
            overflowX: "hidden",
            overflowY: "scroll",
        } as React.CSSProperties;

        return (<div
            style={style}
        >
            <table
                style={{
                    width: "100%",
                }}
            >
                <colgroup>
                    <col style={{ width: "50%" }}></col>
                    <col style={{ width: "50%" }}></col>
                </colgroup>
                <tbody>
                    <tr
                        style={{
                            backgroundColor: "rgba(230, 230, 230, 1)",
                        }}
                    >
                        <th style={{ textAlign: "left" }}>
                            {this.bottomView === "counts-src-ip" ? "Source IP" : "Source IP and TCP port"}
                        </th>
                        <th style={{ textAlign: "left" }}>
                            Count
                        </th>
                    </tr>
                    {[...this.getCounts()].map(([name, count], index) => {
                        return (
                            <tr
                                key={name}
                                style={{
                                    backgroundColor: index % 2 === 0 ? "rgba(255,255,255,1)" : "rgba(230, 230, 230, 1)",
                                }}
                            >
                                <td>
                                    {name}
                                </td>
                                <td>
                                    {count}
                                </td>
                            </tr>
                        )
                    })}
                </tbody>
            </table>
        </div>)
    }

    _ElementDataTable = () => {
        const tableRef = React.useRef<HTMLDivElement>(null);

        this.tableRef = tableRef;

        const [, forceUpdate] = React.useState({});
        this.getTable().updateForceUpdateTableFunc(() => { forceUpdate({}) });
        const ElementLinesInView = this.getTable().getElementLinesInView();

        return (<div
            ref={tableRef}
            style={{
                width: "100%",
                height: "100%",
                fontFamily: defaultFontFamily,
                fontSize: defaultFontSize,
                fontWeight: defaultFontWeight,
                fontStyle: defaultFontStyle,
                display: this.bottomView === "raw-data" ? "inline-flex" : "none",
                flexDirection: "column",
                flexWrap: "nowrap",
                justifyContent: "flex-start",
                alignItems: 'center',
                overflow: "auto",
                border: "solid 1px rgba(0,0,0,1)",
                // do not scroll by itself when the oldest lines are dropped
                overflowAnchor: "none",
            }}>
            {/* header */}
            <this._ElementTableLine key={`table-header`}>
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between" }}>
                    Index
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={0}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between" }}>
                    Receive Time
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={1}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={2} additionalStyle={{ justifyContent: "space-between" }}>
                    CA Server IP
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={2}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={3} additionalStyle={{ justifyContent: "space-between" }}>
                    CA Server TCP Port
                    {/* resizer */}
                    <this._ElementTableHeaderResizer columnIndex={3}></this._ElementTableHeaderResizer>
                </this._ElementTableCell>
            </this._ElementTableLine>

            {/* data lines */}
            <ElementLinesInView
                scrollRef={tableRef}
                lineCount={this.bottomView === "raw-data" ? this.getPackets().getShownCount() : 0}
                drawLine={this._drawPacketLine}
            ></ElementLinesInView>
        </div>
        )
    }

    _drawPacketLine = (line: number) => {
        const index = this.getPackets().getShownIndex(line);
        const data = this.getCaProtoRsrvIsUpData()[index];
        return (
            <this._ElementTableLine key={this.getPackets().getRunningNumber(index)} lineIndex={index}>
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between" }}>
                    {index}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between" }}>
                    {EpicsDate.fromUnixTimeMs(data["msSinceEpoch"]).toString()}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={2} additionalStyle={{ justifyContent: "space-between" }}>
                    {data["ip"]}
                </this._ElementTableCell>
                <this._ElementTableCell columnIndex={3} additionalStyle={{ justifyContent: "space-between" }}>
                    {data["port"]}
                </this._ElementTableCell>
            </this._ElementTableLine>
        );
    }

    // -------------------- packets ----------------

    startCaswServer = () => {
        this.isCapturing = true;
        this.sendCaswCommand("start");
    }

    /** The main process sends the packets to the window, so another widget of this display may still need them. */
    stopCaswServer = () => {
        this.isCapturing = false;
        for (const widget of g_widgets1.getWidgets2().values()) {
            if (widget instanceof Casw && widget.isCapturing) {
                return;
            }
        }
        this.sendCaswCommand("stop");
    }

    sendCaswCommand = (command: "start" | "stop") => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("ca-sw-command", {
            command: command,
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
        })
    }

    /**
     * Many servers can send their beacons at the same time. The packets are collected and
     * shown together, at most every 100 ms.
     */
    handleNewData = (newData: IpcMainProcToDispWin["ca-sw-data"]["data"]) => {
        if (newData.length === 0) {
            return;
        }
        this.lastSecondCount = this.lastSecondCount + newData.length;
        this.getPackets().compareClocks(newData[newData.length - 1]);
        this._newPackets.push(...newData);
        if (this._newPacketsTimer === undefined) {
            this._newPacketsTimer = setTimeout(this.showNewPackets, 100);
        }
    }

    showNewPackets = () => {
        clearTimeout(this._newPacketsTimer);
        this._newPacketsTimer = undefined;
        const droppedCount = this.getPackets().add(this._newPackets, this.bufferSize);
        this._newPackets = [];
        if (droppedCount > 0) {
            this.getTable().dropOldestLines(droppedCount);
        }
        if (this.bottomView === "raw-data") {
            this.getTable().forceUpdateTable?.();
        }
    }

    /**
     * Once per second: send the number of packets to the plot and update the counts
     */
    handleSecondPassed = () => {
        const lastSecondCount = this.lastSecondCount;
        this.lastSecondCount = 0;
        try {
            void g_widgets1.getChannelsManager().put(lastSecondCountChannelName, lastSecondCount);
        } catch (e) {
            Log.error(e);
        }
        if (this.isCountsView()) {
            this.redraw();
        }
    }

    isCountsView = () => {
        return this.bottomView.startsWith("counts-");
    }

    /**
     * How often each source IP or TCP address, depending on the view, was seen in the last
     * N seconds. Only the packets that pass the filter are counted.
     */
    getCounts = (): Map<string, number> => {
        const counts = new Map<string, number>();
        for (const packet of this.getPackets().getShownPacketsAfter(this.getPackets().getStartTime(this.statsNsec))) {
            const name = this.bottomView === "counts-src-ip" ? packet["ip"] : `${packet["ip"]}:${packet["port"]}`;
            counts.set(name, (counts.get(name) ?? 0) + 1);
        }
        return counts;
    }

    /**
     * Show only the packets that match the inputs
     */
    applyFilter = () => {
        const ip = this.filteredIp;
        const port = this.filteredPort;
        this.getPackets().setFilter(packet => {
            return (ip === "" || packet["ip"] === ip) && (port === "" || `${packet["port"]}` === port);
        });
        this.redraw();
    }

    // -------------------- context menu ----------------

    mouseRightButtonDownContextMenuActions: {
        "Copy selected data": any,
        "Copy all data": any,
        "Save selected data": any
        "Save all data": any,
        "Unselect data": any,
        "Clear data": any,
    } = {
            "Copy selected data": () => {
                void copyText(JSON.stringify(this.getSelectedData(), null, 4));
            },
            "Copy all data": () => {
                void copyText(JSON.stringify(this.getCaProtoRsrvIsUpData(), null, 4));
            },
            "Save selected data": () => {
                const result = this.getSelectedData();
                if (result.length > 0) {
                    this.saveData(result);
                }
            },
            "Save all data": () => {
                this.saveData(this.getCaProtoRsrvIsUpData());
            },
            "Unselect data": () => {
                this.getTable().clearSelectedLines();
                this.redraw();
            },
            "Clear data": () => {
                this.clearCaProtoRsrvIsUpData();
                this.redraw();
            },
        };

    /**
     * The selected packets, without the ones that the filter hides
     */
    getSelectedData = () => {
        return this.getPackets().getShownPacketsAt(this.getTable().selectedLines);
    }

    saveData = (data: type_CaProtoRsrvIsUpData[]) => {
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

    clearCaProtoRsrvIsUpData = () => {
        this._newPackets = [];
        this.getPackets().clear();
        this.getTable().clearSelectedLines();
    }

    mouseEventInsideTable = (_pointerX: number, _pointerY: number) => {
        return true;
    }

    // -------------------- helper functions ----------------

    getTable = () => {
        return this._table;
    }

    getPackets = () => {
        return this._packets;
    }

    getCaProtoRsrvIsUpData = () => {
        return this.getPackets().getPackets();
    }

    redraw = () => {
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    }

    /** The table and the plot take the same place. */
    resizeDataViewer = () => {
        resizePlot(this.tableRef?.current);
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Casw_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultCaswTdl.type);
        return structuredClone({
            ...defaultCaswTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Casw.generateDefaultTdl;

    /** The TDL for a utility window. */
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_Casw_tdl => {
        const result = this.generateDefaultTdl();
        result["text"]["EPICS_CA_REPEATER_PORT"] = utilityOptions["EPICS_CA_REPEATER_PORT"];
        return result;
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
    }

    // -------------------- editing and operating mode ----------------

    jobsAsEditingModeBegins() {
        super.jobsAsEditingModeBegins();
        this.stopCaswServer();
    }

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        this.startCaswServer();
    }
}
