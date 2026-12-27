import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1, lastSecondCountChannelName } from "../../global/GlobalVariables";
import { highlightCode } from "../../global/highlightCode";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { ElementRectangleButton, ElementRectangleButtonDefaultBackgroundColor } from "../../helperWidgets/SharedElements/RectangleButton";
import { DataViewer } from "../DataViewer/DataViewer";
import { isToolWindow, movePlotIntoTool } from "../CaSnooper/packetTool";
import { EpicsEnvPage } from "./EpicsEnvPage";
import { EpicsStatsPage, type type_epicsStats } from "./EpicsStatsPage";
import { ProcessesPage } from "./ProcessesPage";
import { ProfilesPage } from "./ProfilesPage";
import { Log } from "../../../common/Log";
import { defaultProfilesViewerTdl, type_ProfilesViewer_tdl } from "../../../common/types/type_widget_tdl";
import type { type_process_info } from "../../../common/types/IpcEventArgType";

// ask again after this time if there is no answer, it may be lost
const PROCESSES_INFO_TIMEOUT_MS = 5000;

export class ProfilesViewer extends BaseWidget {
    showProcessInfo = false;
    showEpicsStats = false;

    processesInfo: type_process_info[] = [];
    // when the present request was sent, undefined if there is an answer
    private _processesInfoRequestTime: number | undefined = undefined;

    epicsStats: type_epicsStats = { udp: {}, tcp: {} };
    DataViewerMoved: boolean = false;

    constructor(widgetTdl: type_ProfilesViewer_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        // periodically request processes info
        this.addSchedule(
            setInterval(() => {
                if (this.showProcessInfo === true) {
                    this.requestProcessesInfo();
                }
                if (this.showEpicsStats === true) {
                    // when we receive the reply, the plot is updated
                    this.requestEpicsStats();
                }
            }, 1000)
        )
    }

    // ------------------------------- elements -------------------------------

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
                <this._ElementBody></this._ElementBody>
            </ErrorBoundary>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={this.getElementBodyRawStyle()}>
                <this._ElementArea></this._ElementArea>
            </div>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const [selection, setSelection] = React.useState("profiles");

        React.useEffect(() => {
            if (this.DataViewerMoved === false) {
                this.DataViewerMoved = movePlotIntoTool();
            }
            highlightCode();
            window.addEventListener("resize", this.resizeDataViewer);
            return () => window.removeEventListener("resize", this.resizeDataViewer);
        }, [])

        return (
            <div
                style={{
                    padding: 40,
                    boxSizing: "border-box",
                    display: "flex",
                    flexDirection: "column",
                }}
            >
                <div
                    style={{
                        display: "flex",
                        flexDirection: "row",
                        marginBottom: "20px",
                    }}
                >
                    <ElementRectangleButton
                        defaultBackgroundColor={selection === "profiles" ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                        marginRight={10}
                        handleClick={() => {
                            setSelection("profiles");
                            this.showProcessInfo = false;
                            this.showEpicsStats = false;
                        }}>
                        Profiles
                    </ElementRectangleButton>

                    <ElementRectangleButton
                        defaultBackgroundColor={selection === "epics-ca-env" ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                        marginRight={10}
                        handleClick={() => {
                            setSelection("epics-ca-env");
                            this.showProcessInfo = false;
                            this.showEpicsStats = false;
                        }}>
                        EPICS Environments
                    </ElementRectangleButton>

                    <ElementRectangleButton
                        defaultBackgroundColor={selection === "processes-info" ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                        marginRight={10}
                        handleClick={() => {
                            setSelection("processes-info");
                            if (this.showProcessInfo === false) {
                                this.requestProcessesInfo();
                            }
                            this.showProcessInfo = true;
                            this.showEpicsStats = false;
                        }}>
                        Processes
                    </ElementRectangleButton>

                    <ElementRectangleButton
                        defaultBackgroundColor={selection === "epics-stats" ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                        marginRight={10}
                        handleClick={() => {
                            setSelection("epics-stats");
                            this.showProcessInfo = false;
                            this.showEpicsStats = true;
                        }}>
                        EPICS Network Statistics
                    </ElementRectangleButton>
                </div>

                <ProfilesPage show={selection === "profiles"} text={this.getText()}></ProfilesPage>
                <EpicsEnvPage show={selection === "epics-ca-env"} envJson={this.getText()["epics-ca-env"]}></EpicsEnvPage>
                <ProcessesPage show={selection === "processes-info"} processesInfo={this.processesInfo} onClose={this.removeProcessInfo}></ProcessesPage>
                <EpicsStatsPage show={selection === "epics-stats"} epicsStats={this.epicsStats} resizePlot={this.resizeDataViewer}></EpicsStatsPage>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // ------------------------------ processes ------------------------------

    /**
     * The main process may need more than one second to collect the information, so there is only one request at a time
     */
    requestProcessesInfo = () => {
        if (this._processesInfoRequestTime !== undefined && Date.now() - this._processesInfoRequestTime < PROCESSES_INFO_TIMEOUT_MS) {
            return;
        }
        if (g_widgets1 !== undefined) {
            this._processesInfoRequestTime = Date.now();
            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
            displayWindowClient.getIpcManager().sendFromRendererProcess("processes-info", {
                displayWindowId: displayWindowClient.getWindowId(),
                widgetKey: this.getWidgetKey(),
                withThumbnail: true,
            })
        }
    }

    updateProcessesInfo = (processesInfo: type_process_info[]) => {
        this._processesInfoRequestTime = undefined;
        this.processesInfo = processesInfo;
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    }

    /** The window was told to close, the next answer comes only after a while. */
    private removeProcessInfo = (displayWindowId: string) => {
        this.processesInfo = this.processesInfo.filter((processInfo) => processInfo["Window ID"] !== displayWindowId);
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    }

    // --------------------------- EPICS statistics ---------------------------

    requestEpicsStats = () => {
        if (g_widgets1 !== undefined) {
            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
            displayWindowClient.getIpcManager().sendFromRendererProcess("epics-stats", {
                displayWindowId: displayWindowClient.getWindowId(),
                widgetKey: this.getWidgetKey(),
            })
        }
    }

    updateEpicsStats = (epicsStats: type_epicsStats) => {
        this.epicsStats = epicsStats;

        // calculate the total # of bytes, including TCP and UDP traffic
        let lastSecondCount = epicsStats["udp"]["bytesReceivedInLastSecond"];
        for (const [, tcpTransportStats] of Object.entries(epicsStats["tcp"])) {
            const bytesReceivedInLastSecond = tcpTransportStats["bytesReceivedInLastSecond"]
            if (bytesReceivedInLastSecond !== undefined) {
                lastSecondCount = lastSecondCount + bytesReceivedInLastSecond;
            }
        }
        try {
            void g_widgets1.getChannelsManager().put(lastSecondCountChannelName, lastSecondCount);
        } catch (e) {
            Log.error(e);
        }

        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    }

    /**
     * Give the plot the size of its area, if the area is shown
     */
    resizeDataViewer = () => {
        if (!isToolWindow()) {
            return;
        }
        const wrapper = document.getElementById("DataViewerWrapper");
        if (wrapper === null || wrapper.offsetWidth === 0 || wrapper.offsetHeight === 0) {
            return;
        }
        for (const widget of g_widgets1.getWidgets2().values()) {
            if (widget instanceof DataViewer) {
                widget.getStyle()["width"] = wrapper.offsetWidth;
                widget.getStyle()["height"] = wrapper.offsetHeight;
                widget.updatePlot();
            }
        }
    }

    // --------------------------------- tdl ---------------------------------

    static generateDefaultTdl = (): type_ProfilesViewer_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultProfilesViewerTdl.type);
        return structuredClone({
            ...defaultProfilesViewerTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = ProfilesViewer.generateDefaultTdl;

    // static method for generating TDL for utility window
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_ProfilesViewer_tdl => {
        const result = this.generateDefaultTdl();
        result.text = utilityOptions as Record<string, any>;
        return result;
    };

    // ------------------------------- sidebar -------------------------------

    createSidebar = () => {
    }
}
