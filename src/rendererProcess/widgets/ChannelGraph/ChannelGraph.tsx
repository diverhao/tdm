import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import type { Network } from "vis-network/standalone";
import { lazyVisNetwork } from "../../lazy/lazyLibraries";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { Log } from "../../../common/Log";
import { defaultChannelGraphTdl, type_ChannelGraph_tdl } from "../../../common/types/type_widget_tdl";
import { type_dbd_menus, type_dbd_records } from "../../../common/types/type_dbd";
import { ChannelGraphSidebar } from "./ChannelGraphSidebar";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { useChannelNameHint } from "../../helperWidgets/ChannelNameHint/useChannelNameHint";
import { Dbd } from "../../../common/Dbd";
import { describeLink, formatNodeValue, getBaseName, isPvLink } from "./channelLinks";
import { decodeText } from "../../channel/characterText";
import { ChannelNetworkData, type type_linkType, type type_nodeValue, type type_recordSource } from "./ChannelNetworkData";

const readTimeout = 10; // seconds

/** What is read from a record. The links have the field names as keys, a field without a value is undefined. */
type type_record = Record<type_linkType, Record<string, string | undefined>> & {
    rtyp: string,
    scan: string,
    calc: string,
    source: type_recordSource,
    /** undefined for a record of an IOC */
    dbFileName?: string,
};

// Define network options
// https://rdrr.io/cran/visNetwork/man/visEdges.html
// https://rdrr.io/cran/visNetwork/man/visNodes.html
const networkOptions = {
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

export class ChannelGraph extends BaseWidget {
    _dbd: Dbd = new Dbd({}, {});
    private _isDbdReceived = false;

    readonly networkData = new ChannelNetworkData();

    dbFiles: Record<string, Record<string, any>[]> = {};

    /** The records that are expanded or are being read right now. */
    private readonly _expandedNames = new Set<string>();

    /** What the user has entered before the record definitions have arrived. */
    private readonly _waitingNames = new Set<string>();

    /** The database files of the expanded records that were not read from an IOC */
    private readonly _dbFileNames = new Map<string, string>();

    /** The nodes whose value is shown, by the key of the channel. */
    private readonly _monitoredNodes = new Map<string, string>();

    /** Changes when the graph is cleared or removed. What was read for the old graph is not used any more. */
    private _graphId = 0;

    network: undefined | Network = undefined;

    forceUpdateConfigPage: () => void = () => { };
    setShowConfigPage: any = () => { };

    constructor(widgetTdl: type_ChannelGraph_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._sidebar = new ChannelGraphSidebar(this);
        // the next display has other channels
        this.addCleanup(() => { this._graphId++; });

        this.registerUtilityWindowResizeCallback((_event: UIEvent) => {
            g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
            g_flushWidgets();
        });
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
            this.showPresentValues();
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={{ ...this.getElementBodyRawStyle() }}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const allStyle = this.getAllStyle();
        const allText = this.getAllText();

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
                <this._ElementChannelGraph></this._ElementChannelGraph>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementChannelGraph = () => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        const [showConfigPage, setShowConfigPage] = React.useState(false);
        this.setShowConfigPage = setShowConfigPage;
        const [channelName, setChannelName] = React.useState("");

        React.useEffect(() => {
            if (g_widgets1.isEditing()) {
                return;
            }
            const timer = setTimeout(() => {
                if (elementRef.current !== null) {
                    this.createNetwork(elementRef.current);
                    const firstChannelName = this.getChannelNames()[0] ?? "";
                    if (firstChannelName.trim() !== "") {
                        setChannelName(firstChannelName);
                    }
                }
            }, 0);
            return () => clearTimeout(timer);
        }, [g_widgets1.isEditing()])

        React.useEffect(() => this.destroyNetwork, []);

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
                    <div style={{
                        display: "flex",
                        flexDirection: "row",
                        alignItems: "center",
                        width: "100%",
                        marginBottom: 15,
                    }}>
                        <div style={{
                            fontSize: 25,
                            fontWeight: "bold",
                        }}>
                            Channel Graph for&nbsp;
                        </div>
                        <this._ElementChannelInput channelName={channelName} setChannelName={setChannelName}></this._ElementChannelInput>
                    </div>
                </div>
                {showConfigPage === true ?
                    <this._ElementConfigPage setShowConfigPage={setShowConfigPage}></this._ElementConfigPage>
                    : null
                }
                {g_widgets1.isEditing() ? <this._ElementMask></this._ElementMask> : null}
            </div>
        );
    };

    private _ElementChannelInput = ({ channelName, setChannelName }: any) => {
        const elementRef = React.useRef<HTMLInputElement>(null);

        // channel name hint
        const formElementRef = React.useRef<HTMLFormElement>(null);

        const channelNameHint = useChannelNameHint(() => {
            const rectForm = formElementRef.current?.getBoundingClientRect();
            return rectForm && {
                left: 0,
                top: rectForm.height + 5,
                width: rectForm.width - 5,
                maxHeight: 200,
            };
        }, (selectedName: string) => {
            channelNameHint.hide();
            setChannelName(selectedName);
            void this.expandNode(selectedName);
        });

        return (
            <form
                ref={formElementRef}
                onSubmit={(event) => {
                    event.preventDefault();
                    channelNameHint.hide();
                    void this.expandNode(channelName);
                }}
                style={{
                    width: "100%",
                    position: "relative",
                }}
            >
                <input
                    ref={elementRef}
                    style={{
                        fontSize: 25,
                        outline: "none",
                        backgroundColor: "rgba(0,0,0,0)",
                        border: "solid 0px black",
                        padding: 0,
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        width: "100%",
                        fontWeight: "bold",
                    }}
                    spellCheck={false}
                    value={channelName}
                    placeholder="channel name"
                    onChange={(event) => {
                        event.preventDefault();
                        setChannelName(event.target.value);
                        channelNameHint.search(event.target.value);
                    }}
                    onMouseEnter={(event) => {
                        event.preventDefault();
                        if (elementRef.current !== null) {
                            elementRef.current.style["color"] = "red";
                        }
                    }}
                    onMouseLeave={(event) => {
                        event.preventDefault();
                        if (elementRef.current !== null) {
                            if (document.activeElement !== elementRef.current) {
                                elementRef.current.style["color"] = "black";
                            }
                        }
                    }}
                    onFocus={(event) => {
                        event.preventDefault();
                        if (elementRef.current !== null) {
                            elementRef.current.style["color"] = "red";
                        }
                    }}
                    onBlur={(event) => {
                        event.preventDefault();
                        channelNameHint.hide();

                        if (elementRef.current !== null) {
                            elementRef.current.style["color"] = "black";
                        }
                    }}
                >
                </input>

                {channelNameHint.element}
            </form>
        )
    }

    _ElementConfigPage = ({ setShowConfigPage }: any) => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdateConfigPage = () => { forceUpdate({}) };

        return (
            <div style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: "100%",
                height: "100%",
                border: "solid 0px black",
                boxSizing: "border-box",
                backgroundColor: "white",
            }}>
                <div style={{
                    display: "inline-flex",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    flexDirection: "column",
                    width: "100%",
                    height: "100%",
                }}>
                    <div style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        width: "80%",
                        marginBottom: 20,
                    }}>
                        <h2>
                            EPICS database files
                        </h2>
                        <div>
                            <ElementRectangleButton
                                marginBottom={15}

                                handleClick={async () => {
                                    this.openDbFile();
                                }}
                            >
                                Open db file
                            </ElementRectangleButton>
                        </div>
                        {Object.keys(this.dbFiles).length === 0 ? "No db file opened." : null}
                        <table>
                            <colgroup>
                                <col style={{ width: "80%" }}></col>
                                <col style={{ width: "15%" }}></col>
                            </colgroup>
                            <tbody>
                                {Object.keys(this.dbFiles).map((dbFileName: string, index: number) => {
                                    return (
                                        <tr key={`${dbFileName}-${index}`}
                                            style={{
                                                backgroundColor: index % 2 === 0 ? "rgba(210, 210, 210, 1)" : "white",
                                            }}
                                        >
                                            <td>
                                                {dbFileName}
                                            </td>
                                            <td>
                                                <img
                                                    style={{
                                                        width: defaultFontSize * 0.8,
                                                        height: defaultFontSize * 0.8,
                                                        cursor: "pointer",
                                                    }}
                                                    src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                                                    onClick={() => {
                                                        delete this.dbFiles[dbFileName];
                                                        forceUpdate({});
                                                    }}
                                                >
                                                </img>
                                                &nbsp;
                                                <img
                                                    style={{
                                                        width: defaultFontSize * 1,
                                                        height: defaultFontSize * 1,
                                                        cursor: "pointer",
                                                    }}
                                                    src={`${getBasePath()}/webpack/resources/webpages/modify-symbol.svg`}
                                                    onClick={() => {
                                                        g_widgets1.getUtilityWindows().openTextEditorWindow({
                                                            displayWindowId: g_widgets1.getRoot().getDisplayWindowClient().getWindowId(),
                                                            widgetKey: this.getWidgetKey(),
                                                            manualOpen: false,
                                                            openNewWindow: true,
                                                            fileName: dbFileName,
                                                            fileContent: "",
                                                        })
                                                    }}
                                                >
                                                </img>
                                                &nbsp;
                                                <img
                                                    style={{
                                                        width: defaultFontSize * 0.8,
                                                        height: defaultFontSize * 0.8,
                                                        cursor: "pointer",
                                                    }}
                                                    src={`${getBasePath()}/webpack/resources/webpages/refresh-symbol.svg`}
                                                    onClick={() => {
                                                        this.openDbFile(dbFileName);

                                                    }}
                                                >
                                                </img>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                    <ElementRectangleButton
                        handleClick={() => {
                            setShowConfigPage(false);
                        }}
                    >
                        OK
                    </ElementRectangleButton>
                </div>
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

    // -------------------- network ----------------

    private createNetwork = (container: HTMLDivElement) => {
        this.destroyNetwork();
        this.network = new (lazyVisNetwork().Network)(container, this.networkData, networkOptions);
        this.network.on("click", this.handleClickNode);
        this.network.on("doubleClick", this.handleDoubleClickNode);
    }

    /** A network that is not destroyed listens to the network data for ever. */
    private destroyNetwork = () => {
        this.network?.destroy();
        this.network = undefined;
    }

    handleClickNode = (params: { nodes: number[] }) => {
        const clickedNode = this.networkData.nodes.get(params.nodes)[0];
        // expandNode() ignores a record that is already expanded or still in expansion
        if (clickedNode?.isPv) {
            void this.expandNode(clickedNode.name);
        }
    }

    /**
     * Open the Probe for this node
     */
    handleDoubleClickNode = (params: { nodes: number[] }) => {
        const clickedNode = this.networkData.nodes.get(params.nodes)[0];
        if (clickedNode?.isPv) {
            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
            displayWindowClient.getIpcManager().sendFromRendererProcess("create-utility-display-window",
                {
                    utilityType: "Probe",
                    utilityOptions: { channelNames: [clickedNode.name] },
                    windowId: displayWindowClient.getWindowId(),
                }
            );
        }
    }

    /**
     * (1) clear all nodes
     * 
     * (2) reset view port
     * 
     * (3) clear the internal data
     * 
     * (4) destroy all channels in this widget
     * 
     * (5) clear channel names, leaving the first channel, because other field channels were 
     *     added to channel names list
     * 
     * (6) process channel names
     */
    clearGraph = () => {
        // (1)
        this.networkData.clear();
        // (2)
        this.network?.moveTo({
            position: { x: 0, y: 0 }, // Default center position
            scale: 1,                 // Default zoom level
            animation: false
        });
        // (3)
        this._expandedNames.clear();
        this._waitingNames.clear();
        this._dbFileNames.clear();
        this._monitoredNodes.clear();
        this._graphId++;

        // (4)
        g_widgets1.getChannelsManager().destroyWidgetChannels(this.getWidgetKey());

        // (5)
        this.getChannelNamesLevel0().splice(1);

        // (6)
        this.processChannelNames();
    }

    // -------------------- expand a record ----------------

    /** Expand the PV with which this widget was opened. */
    private expandFirstNode = () => {
        const firstChannelName = this.getChannelNames()[0];
        if (firstChannelName !== undefined) {
            void this.expandNode(firstChannelName);
        }
    }

    /**
     * Show the record type of a PV and all PVs that its links point to. The nodes are created if necessary.
     *
     * Nothing happens if the record is already expanded or is being read.
     */
    expandNode = async (channelName: string): Promise<void> => {
        const name = this.normalizeName(channelName);
        if (!isPvLink(name) || !this.isEpicsChannel(name) || this._expandedNames.has(name)) {
            return;
        }
        if (!this._isDbdReceived) {
            // the links of a record are known only when its definition has arrived
            this._waitingNames.add(name);
            return;
        }
        const graphId = this._graphId;
        this._expandedNames.add(name);
        try {
            const record = await this.readRecord(name);
            if (graphId !== this._graphId) {
                return; // the graph was cleared while the record was read
            }
            if (record === undefined) {
                this._expandedNames.delete(name); // the user can try again
                return;
            }
            this.addRecordToNetwork(name, record);
        } catch (e) {
            Log.error("Cannot expand", name, "in Channel Graph:", e);
        }
    }

    private addRecordToNetwork = (name: string, record: type_record) => {
        const calcText = record.rtyp.includes("calc") ? ` (${record.calc})` : "";
        if (record.dbFileName !== undefined) {
            this._dbFileNames.set(name, record.dbFileName);
        }
        this.networkData.expandNode(name, `(${record.rtyp}) (${record.scan})${calcText}`, record.source);

        // the links of a record that is read over CA lead to CA PVs, whatever the default protocol is
        const linkProtocol = name.startsWith("ca://") ? "ca://" : "";
        const center = this.network?.getViewPosition() ?? { x: 0, y: 0 }; // Current center in canvas coordinates
        for (const linkType of ["inLinks", "outLinks", "fwdLinks"] as const) {
            for (const [fieldName, linkValue] of Object.entries(record[linkType])) { // "INPA", "pv1.VAL3 NPP MS"
                if (linkValue) {
                    const isPv = isPvLink(linkValue) && this.isEpicsChannel(getBaseName(linkValue));
                    const link = describeLink(fieldName, linkValue, isPv);
                    // the same name as when this node is expanded
                    const nodeName = isPv
                        ? this.normalizeName(link.nodeName.includes("://") ? link.nodeName : linkProtocol + link.nodeName)
                        : link.nodeName;
                    this.networkData.addLink(name, linkType, { ...link, nodeName }, center);
                }
            }
        }

        const channelsManager = g_widgets1.getChannelsManager();
        const key = channelsManager.keyFor(name);
        if (record.source === "IOC" && !this.getChannelNames().some(channelName => channelsManager.keyFor(channelName) === key)) {
            this.getChannelNamesLevel0().push(name);
            this.processChannelNames();
        }
        channelsManager.connectAllChannels([this.getWidgetKey()]);
        this.updateMonitoredNodes();
        // The monitor of a PV can be older than its node, and the value may never change again.
        this.showValues(this._monitoredNodes.keys());
    }

    /**
     * The name of the record for a name that the user or a display file provides, such as " ca://pv1.VAL"
     */
    private normalizeName = (channelName: string) => {
        const channelsManager = g_widgets1.getChannelsManager();
        const name = getBaseName(channelName);
        // the links of a record do not have the prefix, it is needed only for the protocol that is not the default
        const shortName = name.replace(/^(ca|pva):\/\//, "");
        return channelsManager.keyFor(shortName) === channelsManager.keyFor(name) ? shortName : name;
    }

    private isEpicsChannel(name: string): boolean {
        const key = g_widgets1.getChannelsManager().keyFor(name);
        return key !== undefined && (key.startsWith("ca://") || key.startsWith("pva://"));
    }

    // -------------------- read a record ----------------

    /** Read a record from the loaded db files, or from the IOC. Returns undefined if there is no such record. */
    private readRecord = async (name: string): Promise<type_record | undefined> => {
        for (const [dbFileName, records] of Object.entries(this.dbFiles)) {
            // the type "*" is for the fields of a record that is not in this file
            const dbRecord = records.find(record => record["NAME"] === name && record["RTYP"] !== "*");
            if (dbRecord?.["RTYP"]) {
                return {
                    rtyp: dbRecord["RTYP"],
                    scan: dbRecord["SCAN"] ?? "Passive",
                    calc: dbRecord["CALC"] ?? "",
                    source: "dbFile",
                    dbFileName,
                    ...await this.readLinks(dbRecord["RTYP"], async fieldName => dbRecord[fieldName]?.trim()),
                };
            }
        }

        const graphId = this._graphId;
        const readField = async (fieldName: string) => {
            const value = await g_widgets1.getChannelsManager().readChannel(`${name}.${fieldName}`, this.getWidgetKey(), readTimeout);
            return typeof value === "string" ? value : undefined;
        };
        // a plain CA string ends after 39 characters
        const readFullText = async (fieldName: string) => {
            const value = await g_widgets1.getChannelsManager().readChannel(`${name}.${fieldName}$`, this.getWidgetKey(), readTimeout);
            return Array.isArray(value) ? decodeText(value as number[]) : undefined;
        };
        const [rtyp, scan] = await Promise.all([readField("RTYP"), this.readScan(name)]);
        if (!rtyp || graphId !== this._graphId) {
            return undefined;
        }
        const readText = await this.canReadFullText(name) ? readFullText : readField;
        if (graphId !== this._graphId) {
            return undefined;
        }
        const [calc, links] = await Promise.all([
            rtyp.includes("calc") ? readText("CALC") : undefined,
            this.readLinks(rtyp, readText),
        ]);
        return { rtyp, scan: scan ?? "?", calc: calc ?? "", source: "IOC", ...links };
    }

    private canReadFullText = async (name: string): Promise<boolean> => {
        const channelsManager = g_widgets1.getChannelsManager();
        const key = channelsManager.keyFor(name);
        return key !== undefined && key.startsWith("ca://") && await channelsManager.hasFullTextFields(key, this.getWidgetKey());
    }

    /** Read all link fields that the record type has. */
    private readLinks = async (rtyp: string, readField: (fieldName: string) => Promise<string | undefined>) => {
        const readFields = async (fieldNames: string[]) => {
            const values = await Promise.all(fieldNames.map(readField));
            return Object.fromEntries(fieldNames.map((fieldName, index) => [fieldName, values[index]]));
        };
        const dbd = this.getDbd();
        const [inLinks, outLinks, fwdLinks] = await Promise.all([
            readFields(dbd.getRecordInLinkFieldNames(rtyp)),
            readFields(dbd.getRecordOutLinkFieldNames(rtyp)),
            readFields(dbd.getRecordFwdLinkFieldNames(rtyp)),
        ]);
        return { inLinks, outLinks, fwdLinks };
    }

    /** The text of the SCAN field. It comes with the channel, because an IOC can have scan rates of its own. */
    private readScan = async (name: string): Promise<string | undefined> => {
        const owner = `${this.getWidgetKey()}:scan:${this._graphId}:${name}`;
        const channel = g_widgets1.getChannelsManager().createChannel(`${name}.SCAN`, owner);
        if (channel === undefined) {
            return undefined;
        }
        try {
            const [hasMeta, sample] = await Promise.all([channel.getMeta(readTimeout), channel.get(readTimeout)]);
            const text = hasMeta && sample !== undefined ? channel.getValueForDisplay(false) : undefined;
            return typeof text === "string" ? text : undefined;
        } finally {
            channel.destroy(owner);
        }
    }

    // -------------------- values of the records ----------------

    /** @param channelKeys the channels that have new data */
    mapDbrDataWitNewData = (channelKeys: string[]) => {
        this.showValues(channelKeys);
    }

    private showValues = (channelKeys: Iterable<string>) => {
        const channelsManager = g_widgets1.getChannelsManager();
        const values = new Map<string, type_nodeValue>();
        for (const key of channelKeys) {
            const nodeName = this._monitoredNodes.get(key);
            if (nodeName !== undefined) {
                const value = channelsManager.getWidgetValue(key);
                values.set(nodeName, {
                    text: value === undefined ? undefined : formatNodeValue(value),
                    severity: channelsManager.getWidgetSeverity(key),
                });
            }
        }
        this.networkData.showValues(values);
    }

    /** A PV that disconnects or gets other state labels sends no data, but the widget is drawn again. */
    private showPresentValues = () => {
        if (!g_widgets1.isEditing()) {
            this.showValues(this._monitoredNodes.keys());
        }
    }

    private updateMonitoredNodes = () => {
        const channelsManager = g_widgets1.getChannelsManager();
        this._monitoredNodes.clear();
        for (const channelName of this.getChannelNames()) {
            const key = channelsManager.keyFor(channelName);
            const nodeName = this.normalizeName(channelName);
            // the first channel can be a field, such as "pv1.HIHI", that is not the value of the record
            if (key !== undefined && key === channelsManager.keyFor(nodeName)) {
                this._monitoredNodes.set(key, nodeName);
            }
        }
    }

    // -------------------- database files and definitions ----------------

    /**
     * Load a db file. Without a name, bring up a prompt to open one.
     */
    openDbFile = (dbFileName: string | undefined = undefined) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        // we are expecting to have a "db-file-contents" message from main process: {db: dbJson}
        displayWindowClient.getIpcManager().sendFromRendererProcess("load-db-file-contents",
            {
                dbFileName: dbFileName,
                displayWindowId: g_widgets1.getRoot().getDisplayWindowClient().getWindowId(),
                widgetKey: this.getWidgetKey(),
            })
    }

    loadDbFile = (fileName: string, db: Record<string, any>[]) => {
        this.dbFiles[fileName] = db;
        this.forceUpdateConfigPage();
        void this.expandAgain([...this._dbFileNames.keys()].filter(name => this._dbFileNames.get(name) === fileName));
    }

    /** Show the present links of these records. The other nodes keep their places. */
    private expandAgain = async (names: string[]) => {
        const linkedNodeIds = names.flatMap(name => this.networkData.collapseNode(name));
        for (const name of names) {
            this._expandedNames.delete(name);
            this._dbFileNames.delete(name);
        }
        await Promise.all(names.map(this.expandNode));
        this.networkData.removeUnusedNodes(linkedNodeIds);
    }

    processDbd = (result: {
        menus: type_dbd_menus,
        recordTypes: type_dbd_records,
    }) => {
        this._dbd = new Dbd(result["recordTypes"], result["menus"]);
        this._isDbdReceived = true;
        if (!g_widgets1.isEditing()) {
            this.expandFirstNode();
            this._waitingNames.forEach(name => void this.expandNode(name));
        }
        this._waitingNames.clear();
    }

    getDbd = () => {
        return this._dbd;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_ChannelGraph_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultChannelGraphTdl.type);
        return structuredClone({
            ...defaultChannelGraphTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => type_ChannelGraph_tdl = ChannelGraph.generateDefaultTdl;

    /** The TDL for a utility window. */
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_ChannelGraph_tdl => {
        const result = this.generateDefaultTdl();
        result.channelNames = utilityOptions.channelNames as string[];
        return result;
    };

    // override
    getTdlCopy(newKey: boolean = true) {
        const result = super.getTdlCopy(newKey);
        if (this.getChannelNamesLevel0().length > 0) {
            result.channelNames = [this.getChannelNamesLevel0()[0]];
        } else {
            result.channelNames = [];
        }
        return result;
    }

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ChannelGraphSidebar(this);
        }
    }

    // -------------------- editing and operating mode ----------------

    jobsAsEditingModeBegins(): void {
        super.jobsAsEditingModeBegins();
        this.clearGraph();
    }

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        const dbdAssigned = Object.keys(this.getDbd().getRecords()).length > 0;
        if (dbdAssigned) {
            // switch from editing mode to operating mode, with the DBD files already loaded
            // only need to expand node
            this.expandFirstNode();
        } else {
            // the links of a record are known only when its definition has arrived
            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
            const ipcManager = displayWindowClient.getIpcManager();
            // the reply will be handled by this.processDbd()
            ipcManager.sendFromRendererProcess("request-epics-dbd", {
                displayWindowId: displayWindowClient.getWindowId(),
                widgetKey: this.getWidgetKey(),
            })
        }
    }
}
