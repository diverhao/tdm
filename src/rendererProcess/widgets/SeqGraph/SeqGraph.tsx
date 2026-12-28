import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import type { Network } from "vis-network/standalone";
import { lazyVisNetwork } from "../../lazy/lazyLibraries";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { CA_ALARM_STATUS as ChannelAlarmStatus, type_IaValue } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import { SeqGraphConfigPage } from "./SeqGraphConfigPage";
import { SeqGraphLog } from "./SeqGraphLog";
import { SeqGraphSidebar } from "./SeqGraphSidebar";
import { buildStateSets } from "./buildStateSets";
import type { type_seqUpdate } from "./SeqChanges";
import { SeqNetworkData } from "./SeqNetworkData";
import { SeqProgram } from "./SeqProgram";
import type { SeqRun, type_seqCode } from "./SeqRun";
import type { SeqStateSet } from "./SeqStateSet";
import { parseSeq } from "./SeqParser";
import { defaultSeqGraphTdl, type_SeqGraph_tdl } from "../../../common/types/type_widget_tdl";
import { Macros } from "../../../common/Macros";

/** The states and transitions in an event of the network, by id */
type type_clickedItems = { nodes: number[], edges: number[] };

/** Whether a channel value is the same as before. Each update of an array brings a new array. */
const isSameValue = (a: unknown, b: unknown): boolean => {
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((element, index) => Object.is(element, b[index]));
    }
    return Object.is(a, b);
};

export class SeqGraph extends BaseWidget {
    _seqProgram: SeqProgram;
    /** The build of the present program, with the error message if it fails. Its preamble can take some time. */
    private _building: Promise<string[] | undefined> = Promise.resolve(undefined);
    private _lastBuildId = 0;
    /** What the present program was built from, see getSource(). */
    private _builtSource = "";
    /** The macros that the present program was built with. It stays with its PVs when the user edits them. */
    private _builtMacros = new Macros([]);
    /** The channels of the present program are connected, later ones must be connected one by one. */
    private _hasConnectedChannels = false;
    /** How many of the channel names of this widget come from the program, they are the last ones. */
    private _numProgramChannelNames = 0;
    /** The program code in the last undo step */
    private _registeredSeqContent: string;

    /** The channels of the program and their values and alarms in the last update, for value_is_changed(). */
    private _prevSamples = new Map<string, { value?: unknown, severity?: number, alarm?: unknown }>();
    /** What was new in samples that were replaced before the program could see them. */
    private readonly _replacedSamples = new Map<string, type_seqUpdate>();
    /** The channels whose value was new in the last update. */
    private _lastChangedChannelNames = new Set<string>();
    /**
     * The state set whose code was started last, or has gone on after delay() or caput(). A function of the preamble works
     * for it, because it is not told who calls it.
     */
    private _callingStateSet: SeqStateSet | undefined = undefined;

    readonly networkData = new SeqNetworkData();
    network: undefined | Network = undefined;
    // Define network options
    // https://rdrr.io/cran/visNetwork/man/visEdges.html
    // https://rdrr.io/cran/visNetwork/man/visNodes.html
    networkOptions = {
        edges: {
            arrows: 'to',
            font: {
                color: '#000',
                size: 12,
                align: 'middle'
            },
            smooth: true,
            chosen: {
                edge: true,
                label: false,
            },
            color: {
            },
            width: 1,
            selectionWidth: 1.5,
            labelHighlightBold: false,
            arrowStrikethrough: true,
        },
        nodes: {
            font: {
                color: "black",
            },
            labelHighlightBold: false,
            borderWidth: 0,
            borderWidthSelected: 0,
        },
        interaction: {
            hover: false,
            multiselect: true,   // Enable multi-node selection
            selectConnectedEdges: true, // Optionally select edges with nodes
            zoomView: true,
            dragView: true,
        },
        physics: {
            enabled: true,
            solver: 'forceAtlas2Based',
            forceAtlas2Based: {
                gravitationalConstant: -100, // Increase repulsion
                springLength: 200, // minimum edge length
                springConstant: 0.05
            },
            stabilization: {
                enabled: true,
                iterations: 200,
            }
        }
    };

    private readonly _logPanel = new SeqGraphLog(this);
    private readonly _configPage = new SeqGraphConfigPage(this);

    edgePeekContent: string = "";
    forceUpdate: () => void = () => { };
    updateControlElement = () => { };
    setShowConfigPage: any = () => { };
    setShowEdgePeekContent: (show: boolean) => void = () => { };

    constructor(widgetTdl: type_SeqGraph_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this._registeredSeqContent = this.getText()["seqContent"];
        this.setReadWriteType("write");

        this.setMacros(new Macros(widgetTdl.macros));
        this._sidebar = new SeqGraphSidebar(this);

        this._seqProgram = new SeqProgram(this);
        // A display that is reloaded or edited must not leave a program behind that nobody can stop.
        this.addCleanup(() => {
            this._building = Promise.resolve(undefined);
            this.stopSeqProgram();
        });
    }

    // ------------------------------- elements -------------------------------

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
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <>
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this.getSidebar()?.getElement() : null}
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
        const [, forceUpdate] = React.useState({});
        this.forceUpdate = () => { forceUpdate({}) };

        return (
            <div
                style={{
                    display: "inline-flex",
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
                    color: allStyle["color"],
                    outline: this._getElementAreaRawOutlineStyle(),
                    boxSizing: "border-box",

                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementSeqGraph></this._ElementSeqGraph>
                <this._logPanel._Element></this._logPanel._Element>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    _ElementSeqGraph = () => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        const [showEdgePeekContent, setShowEdgePeekContent] = React.useState(false);
        this.setShowEdgePeekContent = setShowEdgePeekContent;
        const [showConfigPage, setShowConfigPage] = React.useState(false);
        this.setShowConfigPage = setShowConfigPage;

        React.useEffect(() => {
            // the graph remains visible when the editing mode begins
            if (g_widgets1.isEditing()) {
                return;
            }
            const timer = setTimeout(() => {
                if (elementRef.current !== null) {
                    this.createNetwork(elementRef.current);
                }
            }, 0);
            return () => clearTimeout(timer);
        }, [g_widgets1.isEditing()])

        React.useEffect(() => this.destroyNetwork, []);

        // hide the peek page on any mouse down outside of it
        React.useEffect(() => {
            if (showEdgePeekContent === false) {
                return;
            }
            const handleMouseDown = (event: MouseEvent) => {
                if (event.target !== null && event.target !== document.getElementById("edgePeekContent")) {
                    setShowEdgePeekContent(false);
                }
            };
            window.addEventListener("mousedown", handleMouseDown);
            return () => window.removeEventListener("mousedown", handleMouseDown);
        }, [showEdgePeekContent])

        return (
            <div style={{
                position: "relative",
                display: "inline-flex",
                boxSizing: "border-box",
                width: "100%",
                height: "100%",
            }}>
                <div
                    ref={elementRef}
                    style={{
                        position: "absolute",
                        width: "100%",
                        height: "100%",
                        boxSizing: "border-box",
                    }}
                >
                    {/* to be replaced by vis */}
                </div>
                {/* title */}
                <div style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    display: "inline-flex",
                    flexDirection: "column",
                    padding: 20,
                    alignItems: "flex-start",
                    width: "100%",
                    boxSizing: "border-box",
                }}>
                    <this._ElementControl ></this._ElementControl>
                </div>

                <this._configPage._Element showConfigPage={showConfigPage} setShowConfigPage={setShowConfigPage}></this._configPage._Element>

                {g_widgets1.isEditing() ? <this._ElementMask></this._ElementMask> : null}
                {showEdgePeekContent === true ?
                    <div
                        id="edgePeekContent"
                        style={{
                            position: "absolute",
                            border: "solid 1px rgba(150, 150, 150, 1)",
                            top: 60,
                            left: 20,
                            padding: 10,
                            zIndex: 10000,
                            borderRadius: 7,
                            maxWidth: "50%",
                            maxHeight: "50%",
                            overflow: "auto",
                            userSelect: "text",
                            backgroundColor: "rgba(245, 245, 245, 1)",
                            fontFamily: "monospace"
                        }}
                        onMouseDown={(event) => { event.stopPropagation() }}
                    >
                        {this.edgePeekContent.split("\n").map((line: string, index: number) => {
                            // "// ----- conditions in state s1 -----" or "// ----- state s1 -----"
                            const title = line.match(/^\/\/ ----- (?:conditions in )?state (\w+) -----$/);
                            if (title !== null) {
                                return (
                                    <div
                                        key={index}
                                        onMouseDown={(event) => { event.stopPropagation() }}
                                        style={{
                                            cursor: "pointer",
                                            fontWeight: "bold",
                                        }}
                                        onClick={() => {
                                            if (this._configPage.scrollToString(new RegExp(`state[\\s]+${title[1]}[\\s]*{`)) === true) {
                                                this.setShowConfigPage(true);
                                            }
                                        }}
                                    >
                                        {line} {"\n"}
                                    </div>
                                )
                            } else if (line === "") {
                                return <div key={index}>{"\n"}</div>
                            } else {
                                return (
                                    <div key={index} onMouseDown={(event) => { event.stopPropagation() }}>
                                        {line}
                                    </div>
                                )
                            }
                        })}
                    </div>
                    : null
                }

            </div>
        );
    };

    private _ElementControl = () => {
        const [, forceUpdate] = React.useState({});
        this.updateControlElement = () => { forceUpdate({}) };
        const isRunning = this.getSeqProgram().getStatus() === "running";

        return (
            <div style={{
                display: "flex",
                flexDirection: "row",
                // at the default width of the widget there is no space for all buttons in one line
                flexWrap: "wrap",
                rowGap: 5,
                alignItems: "center",
                width: "100%",
                marginBottom: 15,
                fontSize: 25,
                fontWeight: "bold",
            }}>
                Seq Graph

                <ElementRectangleButton
                    handleClick={() => {
                        this._logPanel.setShowContent(false);
                        this.setShowConfigPage(true);
                    }}
                    marginLeft={40}
                >
                    Edit Program Code
                </ElementRectangleButton>

                <ElementRectangleButton
                    handleClick={() => {
                        this.getSeqProgram().clearLog();
                        void this.buildSeqProgram();
                        // the channel in the sidebar stays connected, also if the program cannot be built
                        g_widgets1.getChannelsManager().connectAllChannels([this.getWidgetKey()]);
                        this.forceUpdate();
                    }}
                    marginLeft={10}
                >
                    Re-build Program
                </ElementRectangleButton>

                {this.getEmulateMode() === true && !isRunning ? "" :
                    <ElementRectangleButton
                        handleClick={() => {
                            if (this.getSeqProgram().getStatus() === "running") {
                                this.stopSeqProgram();
                            } else {
                                void this.startSeqProgram();
                            }
                        }}
                        marginLeft={10}
                    >
                        {isRunning ? "Stop" : "Run"}
                    </ElementRectangleButton>
                }

            </div>
        )
    }

    _ElementMask = () => {
        return <div style={{
            position: "absolute",
            display: "inline-flex",
            width: "100%",
            height: "100%",
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: "rgba(0, 0, 0, 0)",
        }}>
        </div>
    }

    // ------------------------------- network -------------------------------

    private createNetwork = (container: HTMLDivElement) => {
        this.destroyNetwork();
        const network = new (lazyVisNetwork().Network)(container, this.networkData, this.networkOptions);
        network.on("click", (params: type_clickedItems) => this.handleClickEdge(params, false));
        network.on("doubleClick", (params: type_clickedItems) => this.handleClickEdge(params));
        network.on("dragStart", (params: type_clickedItems) => this.handleClickEdge(params, false));
        network.on("deselectNode", () => this.networkData.selectNode(undefined));
        this.network = network;
    }

    /** A network that is not destroyed listens to the network data for ever. */
    private destroyNetwork = () => {
        this.network?.destroy();
        this.network = undefined;
    }

    /**
     * Highlight the transitions of the clicked state, and show the code of the clicked state or transition.
     */
    handleClickEdge = (params: type_clickedItems, showPeek: boolean = true) => {
        const clickedNode = this.networkData.nodes.get(params.nodes)[0];
        if (clickedNode !== undefined) {
            this.networkData.selectNode(clickedNode.id);
        }
        const clicked = params.nodes.length > 0 ? clickedNode : this.networkData.edges.get(params.edges)[0];
        if (clicked !== undefined && showPeek === true) {
            this.edgePeekContent = clicked.content;
            this.setShowEdgePeekContent(true);
        }
    }

    // ------------------------------- program -------------------------------

    /**
     * Build the program and its graph from the source code. A program that exists is stopped and removed first.
     *
     * (1) compile the preamble and all state sets, so that nothing runs if one of them has a syntax error
     *
     * (2) run the preamble, it connects the channels and fills the "global" object, then add the state sets to the program
     *
     * (3) add the channels to this widget and connect them
     *
     * (4) fill the network graph
     */
    buildSeqProgram = () => {
        this._building = this.build();
        return this._building;
    }

    /** @returns the messages for the user if the program cannot be built */
    private build = async (): Promise<string[] | undefined> => {
        const buildId = ++this._lastBuildId;
        this.clearSeqProgram();
        const program = this.getSeqProgram();
        const run = program.getRun();
        try {
            const emulateMode = this.getEmulateMode();
            this._builtSource = this.getSource();
            this._builtMacros = this.getAllMacros();
            const { preamble, stateSets: stateSetsData } = parseSeq(this.replaceMacros(this.getText()["seqContent"]), emulateMode);

            // (1)
            const global: Record<string, unknown> = {};
            // A function that the preamble keeps in "global" is called by the states of all later runs. After the
            // next build it still belongs to the first run, which is stopped then. Stop ends such a function when it waits
            // for delay() or caput(). If it waits for something else, such as fetch(), it goes on when the program runs again.
            const getRun = () => buildId === this._lastBuildId ? program.getRun() : run;
            const runPreamble = emulateMode ? undefined : this.compile(preamble, global, undefined, false, getRun);
            const stateSets = buildStateSets(stateSetsData, program, (code, stateSet, isCondition) => {
                // in emulation mode the code can be in another language
                return emulateMode ? () => undefined : this.compile(code, global, stateSet, isCondition);
            });

            // (2)
            if (runPreamble !== undefined) {
                await runPreamble(run);
                run.check();
            }
            stateSets.forEach(program.addStateSet);

            // (3)
            this.connectProgramChannels();
            this._hasConnectedChannels = true;

            // (4)
            // vis finds places for the nodes only when it gets a whole graph, nodes that are added later lie on top of each other.
            // It must not know the new edges before: setData() drops its present edges, but not their listeners.
            this.network?.setData({ nodes: [], edges: [] });
            this.networkData.addStateSets(stateSets);
            this.network?.setData(this.networkData);
        } catch (e) {
            const messages = ["Error building the seq program.", `${e}`];
            if (!run.isStopped()) { // otherwise the display was changed while the preamble was waiting
                // what the preamble has started must not go on without the program
                run.stop();
                Log.error(e);
                this.showErrorMessage(messages);
            }
            return messages;
        }
        return undefined;
    }

    /** Everything that the program is built from */
    private getSource = () => {
        return JSON.stringify([this.getEmulateMode(), this.getText()["seqContent"], this.getAllMacros().getArr()]);
    }

    /**
     * Add the channels of the program that this widget does not have yet, and connect them. The macros are filled in here,
     * because a connect() in a state can come after an edit of the macros.
     */
    private connectProgramChannels = () => {
        const channelNames = this.getSeqProgram().getChannelNames();
        this.getChannelNamesLevel0().push(...channelNames.slice(this._numProgramChannelNames).map(this.expandName));
        this._numProgramChannelNames = channelNames.length;
        this.processChannelNames();
        g_widgets1.getChannelsManager().connectAllChannels([this.getWidgetKey()]);
    }

    /**
     * Turn a piece of the user's code into a function. The code can use "await".
     *
     * @param global the object that all pieces of a program share
     * @param stateSet the state set that the code belongs to, undefined for the preamble
     * @param isCondition in a condition delay() does not wait
     * @param getRun Tells the run that the code belongs to. The default is the run for which the function is called.
     */
    private compile = (
        code: string,
        global: Record<string, unknown>,
        stateSet?: SeqStateSet,
        isCondition: boolean = false,
        getRun?: () => SeqRun,
    ): type_seqCode => {
        const createFunction = new Function("connect", "caput", "value_of", "delay", "global", "value_is_changed", "alarm_of", "severity_of", "print", `
        return async () => {
          ${code}
        };
      `);
        return (calledRun: SeqRun) => {
            const currentRun = getRun ?? (() => calledRun);
            this._callingStateSet = stateSet;
            const currentStateSet = () => stateSet ?? this._callingStateSet;
            // Other state sets have worked while the code was waiting for this promise.
            const goOnForSameStateSet = <T,>(run: SeqRun, promise: Promise<T>): Promise<T> => {
                const caller = currentStateSet();
                const goOn = () => {
                    if (caller !== undefined && !run.isStopped()) {
                        this._callingStateSet = caller;
                    }
                };
                // it is registered before the "await" in the user's code, so this code goes on right after it
                promise.then(goOn, goOn);
                return promise;
            };
            return createFunction(
                (...channelNames: string[]) => currentRun().perform(() => this.connect(...channelNames)),
                (channelName: string, value: type_IaValue) => {
                    const run = currentRun();
                    const written = run.perform(() => this.caput(channelName, value, currentStateSet()));
                    // Code of a stopped run must not go on: a function of the preamble that it calls would work for the next run.
                    return goOnForSameStateSet(run, run.whileRunning(written));
                },
                this.value_of,
                (seconds: number) => {
                    const run = currentRun();
                    return isCondition && stateSet
                        ? run.perform(() => stateSet.isDelayOver(seconds))
                        : goOnForSameStateSet(run, run.delay(seconds));
                },
                global,
                // without a state set, for example in a timer of the preamble, it is the last update that counts
                (channelName: string) => currentStateSet()?.isChanged(channelName) ?? this._lastChangedChannelNames.has(channelName),
                this.alarm_of,
                this.severity_of,
                (info: string) => currentRun().perform(() => this.getSeqProgram().prependLog(info)),
            )();
        };
    }

    replaceMacros = (code: string) => {
        return code.replace(/(?<!\$)\{([^{}]+)\}/g, (_match, key) => {
            for (const macro of this.getMacros().getArr()) {
                if (macro[0] === key) {
                    return macro[1];
                }
            }
            return "{" + key + "}";
        });
    }

    startSeqProgram = async () => {
        const building = this._building;
        const errorMessages = await building;
        // the program can have been removed or replaced in the meantime, or it shall only be shown
        if (building !== this._building || g_widgets1.isEditing() || this.getEmulateMode()) {
            return;
        }
        if (errorMessages !== undefined) {
            this.showErrorMessage(errorMessages);
            return;
        }
        if (this._builtSource !== this.getSource()) {
            this.getSeqProgram().prependLog("The code, the macros or the emulation mode were changed after the last build. The program runs without these changes until it is re-built.");
        }
        Log.info("Start Seq program");
        await this.getSeqProgram().start();
    }

    /**
     * The program stops at once, also in the middle of an action.
     */
    stopSeqProgram = () => {
        if (this.getSeqProgram().getStatus() === "running") {
            Log.info("Stop Seq program");
        }
        this.getSeqProgram().pause();
    }

    /**
     * (1) stop the program and remove its state sets and channel names
     *
     * (2) remove all nodes and edges
     *
     * (3) reset view port
     *
     * (4) destroy all channels in this widget
     *
     * (5) remove the channel names of the program from this widget, the next build adds them again
     */
    clearSeqProgram = () => {
        // (1)
        this.getSeqProgram().clear();
        this._prevSamples.clear();
        this._replacedSamples.clear();
        this._lastChangedChannelNames.clear();
        this._callingStateSet = undefined;
        this._hasConnectedChannels = false;

        // (2)
        this.networkData.clear();

        // (3)
        this.network?.moveTo({
            position: { x: 0, y: 0 }, // Default center position
            scale: 1,                 // Default zoom level
            animation: false
        });

        // (4)
        g_widgets1.getChannelsManager().destroyWidgetChannels(this.getWidgetKey());

        // (5)
        this.removeProgramChannelNames();
        this.processChannelNames();
    }

    /** The widget keeps the channel that is set in the sidebar, it decides about the alarm border. */
    private removeProgramChannelNames = () => {
        const channelNames = this.getChannelNamesLevel0();
        channelNames.splice(channelNames.length - this._numProgramChannelNames);
        this._numProgramChannelNames = 0;
    }

    /** Compare the channels with their previous samples. */
    private findUpdates = (channelNames: string[]): type_seqUpdate[] => {
        const updates: type_seqUpdate[] = [];
        const keys = new Set(channelNames);
        for (const [channelName, prev] of this._prevSamples) {
            if (keys.has(this.keyOf(channelName))) {
                const sample = {
                    // a PV that is lost and comes back with the same value has not changed
                    value: this.value_of(channelName) ?? prev.value,
                    severity: this.severity_of(channelName),
                    alarm: this.alarm_of(channelName),
                };
                const replaced = this._replacedSamples.get(channelName);
                updates.push({
                    channelName,
                    hasNewValue: replaced?.hasNewValue === true || !isSameValue(prev.value, sample.value),
                    hasNewAlarm: replaced?.hasNewAlarm === true || prev.severity !== sample.severity || prev.alarm !== sample.alarm,
                });
                this._prevSamples.set(channelName, sample);
            }
        }
        return updates;
    }

    /** Called while a channel holds a sample that the next one replaces at once. A short pulse is a change, too. */
    mapReplacedSample = (channelName: string) => {
        for (const update of this.findUpdates([channelName])) {
            this._replacedSamples.set(update.channelName, update);
        }
    }

    /** A condition can ask for the severity of a PV that is not connected. */
    handleChannelDisconnected() {
        const channels = g_widgets1.getChannelsManager();
        const isLost = (channelName: string) => !channels.findChannel(this.expandName(channelName))?.isConnected();
        this.mapDbrDataWitNewData([...this._prevSamples.keys()].filter(isLost).map(this.keyOf));
    }

    mapDbrDataWitNewData = (channelNames: string[]) => {
        const updates = this.findUpdates(channelNames);
        this._replacedSamples.clear();
        this._lastChangedChannelNames = new Set(updates.filter(({ hasNewValue }) => hasNewValue).map(({ channelName }) => channelName));
        void this.getSeqProgram().checkCurrentStates(updates);
    }

    // ------------------------ invoked by the program ------------------------

    /** Invoked by the program when its log has changed. */
    updateLogElement = () => {
        this._logPanel.update();
    }

    /** Invoked by the program whenever a state set goes to another state. */
    showCurrentStates = () => {
        this.networkData.showCurrentStates(this.getSeqProgram().getStateSets());
    }

    /** Invoked by the program when it starts or stops. */
    showProgramStatus = () => {
        this.updateControlElement();
    }

    showErrorMessage = (messages: string[]) => {
        g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox({
            info: {
                messageType: "error",
                humanReadableMessages: messages,
                rawMessages: [],
            }
        });
    }

    /** Whether the PV has this value. An enum PV can be written with its text or its number. */
    hasValue = (channelName: string, value: type_IaValue) => {
        const channel = g_widgets1.getChannelsManager().findChannel(this.expandName(channelName));
        return isSameValue(this.value_of(channelName), value) || isSameValue(channel?.getValue(), value);
    }

    // -------------------- functions for the user's code --------------------

    /**
     * The macros that this widget had when the program was built. The channels manager only knows the present ones of the
     * window, and the program would write to another PV than the one it is connected to.
     */
    private expandName = (channelName: string) => {
        // the name comes from the user's code, it can be missing
        return channelName?.includes("$") ? BaseWidget.expandChannelName(channelName, this._builtMacros) : channelName;
    };

    /** Two names with the same key are the same channel. */
    private keyOf = (channelName: string) => g_widgets1.getChannelsManager().keyFor(this.expandName(channelName)) ?? "";

    value_of = (channelName: string) => g_widgets1.getChannelsManager().getWidgetValue(this.expandName(channelName));

    severity_of = (channelName: string) => g_widgets1.getChannelsManager().getWidgetSeverity(this.expandName(channelName));

    alarm_of = (channelName: string) => g_widgets1.getChannelsManager().getStatus(this.expandName(channelName)) ?? ChannelAlarmStatus.UDF;

    /** The state set whose code writes the PV learns that the program can get an update with the new value. */
    private caput = (channelName: string, value: type_IaValue, stateSet: SeqStateSet | undefined) => {
        const name = this.expandName(channelName);
        let handleRefused: (() => void)[] = [];
        if (stateSet !== undefined && g_widgets1.getChannelsManager().findChannel(name)?.isConnected()) {
            const key = this.keyOf(channelName);
            // the name in connect() can be another one, for example with a macro
            const connectedNames = [...this._prevSamples.keys()].filter(connectedName => this.keyOf(connectedName) === key);
            handleRefused = connectedNames.map(connectedName => stateSet.expectNewValue(connectedName, value));
        }
        return g_widgets1.getChannelsManager().put(name, value, { mayCutText: true }).then(isSent => {
            if (!isSent) {
                handleRefused.forEach(handle => handle());
            }
            return isSent;
        });
    }

    /** Can be called more than once, also by a state. */
    connect = (...channelNames: string[]) => {
        const connected = this.getSeqProgram().getChannelNames();
        const newNames = new Set(channelNames.filter(name => !connected.includes(name)));
        for (const name of newNames) {
            connected.push(name);
            this._prevSamples.set(name, {});
        }
        if (this._hasConnectedChannels && newNames.size > 0) {
            this.connectProgramChannels();
        }
    }

    // ------------------------- getters and setters -------------------------

    getSeqProgram = () => {
        return this._seqProgram;
    }

    getEmulateMode = (): boolean => {
        return this.getText()["emulateMode"] ?? false;
    }

    /** The mode is saved with the display, so the change is an undo step. */
    setEmulateMode = (newMode: boolean) => {
        this.getText()["emulateMode"] = newMode;
        g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    }

    // --------------------------------- tdl ---------------------------------

    static generateDefaultTdl = (): type_SeqGraph_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultSeqGraphTdl.type);
        return structuredClone({
            ...defaultSeqGraphTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = SeqGraph.generateDefaultTdl;

    // static method for generating TDL for utility window, which has no options
    static generateWidgetTdl = (_utilityOptions: Record<string, any>): type_SeqGraph_tdl => {
        return this.generateDefaultTdl();
    };

    getTdlCopy(newKey: boolean = true) {
        const result = super.getTdlCopy(newKey);
        // the channel names of the program come from its code
        result.channelNames.splice(result.channelNames.length - this._numProgramChannelNames);
        result.macros = structuredClone(this.getMacros().getArr());
        return result;
    }

    // --------------------- undo steps of the program code ---------------------

    /**
     * Make an undo step of the changes in the program code. Each step copies the whole display, so this is not
     * done for each key, but when the text area loses the focus and before the display is saved or closed.
     */
    registerSeqContent = () => {
        const seqContent = this.getText()["seqContent"];
        if (seqContent !== this._registeredSeqContent) {
            this._registeredSeqContent = seqContent;
            g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        }
    }

    /** For all programs of this display, a shortcut or the title bar does not take the focus from the text area. */
    static registerAllSeqContents = () => {
        for (const widget of g_widgets1.getWidgets2().values()) {
            if (widget instanceof SeqGraph) {
                widget.registerSeqContent();
            }
        }
    }

    // ------------------------------- sidebar -------------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new SeqGraphSidebar(this);
        }
    }

    // ------------------------------ life cycle ------------------------------

    jobsAsEditingModeBegins(): void {
        this.stopSeqProgram();
        this.removeProgramChannelNames();
        super.jobsAsEditingModeBegins();
    }

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        void this.buildSeqProgram();
    }
}
