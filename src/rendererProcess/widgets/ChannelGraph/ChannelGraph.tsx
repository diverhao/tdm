import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import type { Network, Position } from "vis-network/standalone";
import { ChannelProtocol } from "../../../common/Epics";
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
};

type type_nodeEvent = { nodes: number[], pointer?: { DOM: Position } };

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

    /** A new read of one record supersedes any older read of it, including an IOC fallback. */
    private readonly _expansions = new Map<string, number>();
    private _lastReadId = 0;

    /** What the user has entered before the record definitions have arrived. */
    private readonly _waitingNames = new Set<string>();

    /** Monitors added by expansion, separate from the startup channel configured in the display. */
    private readonly _additionalChannels = new Set<string>();

    /** The nodes whose value is shown, by the key of the channel. */
    private readonly _monitoredNodes = new Map<string, string>();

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
        this.addCleanup(() => this._expansions.clear());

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
                    outline: this.calcOutline(),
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
                        minHeight: 0,
                        overflowY: "auto",
                        whiteSpace: "normal",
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
                        <table style={{ tableLayout: "fixed", width: "100%", flexShrink: 0 }}>
                            <colgroup>
                                <col />
                                <col style={{ width: 4.5 * defaultFontSize }} />
                            </colgroup>
                            <tbody>
                                {Object.keys(this.dbFiles).map((dbFileName: string, index: number) => {
                                    return (
                                        <tr key={`${dbFileName}-${index}`}
                                            style={{
                                                backgroundColor: index % 2 === 0 ? "rgba(210, 210, 210, 1)" : "white",
                                            }}
                                        >
                                            <td style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                                                {dbFileName}
                                            </td>
                                            <td style={{ whiteSpace: "nowrap" }}>
                                                <img
                                                    style={{
                                                        width: defaultFontSize * 0.8,
                                                        height: defaultFontSize * 0.8,
                                                        cursor: "pointer",
                                                    }}
                                                    src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                                                    onClick={() => this.updateDbFile(dbFileName)}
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
                        additionalStyle={{ flexShrink: 0 }}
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

    /** The selection can include other nodes, or no longer include the one just clicked. */
    private clickedNode = ({ nodes, pointer }: type_nodeEvent) => {
        const id = pointer ? this.network?.getNodeAt(pointer.DOM) : nodes.length === 1 ? nodes[0] : undefined;
        return id === undefined ? undefined : this.networkData.nodes.get(id);
    }

    handleClickNode = (params: type_nodeEvent) => {
        const clickedNode = this.clickedNode(params);
        // expandNode() ignores a record that is already expanded or still in expansion
        if (clickedNode?.isPv) {
            void this.expandNode(clickedNode.name);
        }
    }

    /**
     * Open the Probe for this node
     */
    handleDoubleClickNode = (params: type_nodeEvent) => {
        const clickedNode = this.clickedNode(params);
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

    /** Forget the search and its subscriptions. Keep only the configured startup channel. */
    clearGraph = () => {
        this.networkData.clear();
        this.network?.moveTo({
            position: { x: 0, y: 0 }, // Default center position
            scale: 1,                 // Default zoom level
            animation: false
        });
        this._expansions.clear();
        this._waitingNames.clear();
        this._additionalChannels.clear();
        this._monitoredNodes.clear();
        g_widgets1.getChannelsManager().destroyWidgetChannels(this.getWidgetKey());
        this.processChannelNames();
    }

    /** Without a preset PV the frame shows the alarm of the record that was entered first. */
    private calcOutline = () => {
        const [firstName] = this._additionalChannels;
        return this.getChannelNamesLevel0()[0] === undefined && firstName !== undefined
            ? this._getElementAreaRawOutlineStyle(g_widgets1.getChannelsManager().getWidgetSeverity(firstName), firstName)
            : this._getElementAreaRawOutlineStyle();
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
        if (!isPvLink(name) || !this.isEpicsChannel(name) || this._expansions.has(name)) {
            return;
        }
        if (!this._isDbdReceived) {
            // the links of a record are known only when its definition has arrived
            this._waitingNames.add(name);
            return;
        }
        const readId = ++this._lastReadId;
        this._expansions.set(name, readId);
        try {
            const record = await this.readRecord(name, readId);
            if (this._expansions.get(name) !== readId) return;
            if (record === undefined) {
                this._expansions.delete(name); // the user can try again
                return;
            }
            this.addRecordToNetwork(name, record);
        } catch (e) {
            if (this._expansions.get(name) !== readId) return;
            this._expansions.delete(name);
            Log.error("Cannot expand", name, "in Channel Graph:", e);
        }
    }

    private addRecordToNetwork = (name: string, record: type_record) => {
        const calcText = record.rtyp.includes("calc") ? ` (${record.calc})` : "";
        const channelsManager = g_widgets1.getChannelsManager();
        this.networkData.expandNode(name, `(${record.rtyp}) (${record.scan})${calcText}`, record.source, this.network);

        // the links of a record that is read over CA lead to CA PVs, whatever the default protocol is
        const linkProtocol = name.startsWith("ca://") ? "ca://" : "";
        const center = this.network?.getViewPosition() ?? { x: 0, y: 0 }; // Current center in canvas coordinates
        for (const linkType of ["inLinks", "outLinks", "fwdLinks"] as const) {
            for (const [fieldName, linkValue] of Object.entries(record[linkType])) { // "INPA", "pv1.VAL3 NPP MS"
                if (linkValue) {
                    const target = linkValue.includes("://") ? linkValue : linkProtocol + linkValue.trim();
                    const nodeName = this.normalizeName(target);
                    const isPv = isPvLink(linkValue) && this.isEpicsChannel(nodeName);
                    const link = describeLink(fieldName, linkValue, isPv, channelsManager.getProtocol(nodeName) === ChannelProtocol.PVA);
                    this.networkData.addLink(name, linkType, isPv ? { ...link, nodeName } : link, center);
                }
            }
        }

        const key = channelsManager.keyFor(name);
        if (record.source === "IOC" && !this.getChannelNames().some(channelName => channelsManager.keyFor(channelName) === key)) {
            this._additionalChannels.add(name);
            this.processChannelNames();
        } else if (record.source === "dbFile" && this._additionalChannels.delete(name)) {
            channelsManager.destroyChannel(name, this.getWidgetKey());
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
        const expanded = channelName.includes("$") ? this.getAllMacros().apply(channelName) : channelName;
        const name = getBaseName(expanded, channelsManager.getProtocol(expanded) === ChannelProtocol.PVA);
        // the links of a record do not have the prefix, it is needed only for the protocol that is not the default
        const shortName = name.replace(/^(ca|pva):\/\//, "");
        return channelsManager.keyFor(shortName) === channelsManager.keyFor(name) ? shortName : name;
    }

    private isEpicsChannel(name: string): boolean {
        const key = g_widgets1.getChannelsManager().keyFor(name);
        return key !== undefined && (key.startsWith("ca://") || key.startsWith("pva://"));
    }

    // -------------------- read a record ----------------

    /** In a template file the names have macros. */
    private getDbRecordName = ({ NAME }: Record<string, any>): string => `${NAME}`.includes("$") ? this.getAllMacros().apply(NAME) : NAME;

    private findDbRecord = (name: string) => {
        for (const records of Object.values(this.dbFiles)) {
            // the type "*" is for the fields of a record that is not in this file
            const dbRecord = records.find(record => record["RTYP"] !== "*" && this.getDbRecordName(record) === name);
            if (dbRecord?.["RTYP"]) return dbRecord;
        }
        return undefined;
    }

    /** Read a record from the loaded db files, or from the IOC. Returns undefined if there is no such record. */
    private readRecord = async (name: string, readId: number): Promise<type_record | undefined> => {
        const dbRecord = this.findDbRecord(name);
        if (dbRecord) {
            return {
                rtyp: dbRecord["RTYP"],
                scan: dbRecord["SCAN"] ?? "Passive",
                calc: dbRecord["CALC"] ?? "",
                source: "dbFile",
                ...await this.readLinks(dbRecord["RTYP"], async fieldName => dbRecord[fieldName]?.trim()),
            };
        }

        const readField = async (fieldName: string) => {
            const value = await g_widgets1.getChannelsManager().readChannel(`${name}.${fieldName}`, this.getWidgetKey(), readTimeout);
            return typeof value === "string" ? value : undefined;
        };
        // a plain CA string ends after 39 characters
        const readFullText = async (fieldName: string) => {
            const value = await g_widgets1.getChannelsManager().readChannel(`${name}.${fieldName}$`, this.getWidgetKey(), readTimeout);
            return Array.isArray(value) ? decodeText(value as number[]) : undefined;
        };
        const [rtyp, scan] = await Promise.all([readField("RTYP"), this.readScan(name, readId)]);
        if (!rtyp || this._expansions.get(name) !== readId) {
            return undefined;
        }
        const readText = await this.canReadFullText(name) ? readFullText : readField;
        if (this._expansions.get(name) !== readId) {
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
    private readScan = async (name: string, readId: number): Promise<string | undefined> => {
        const owner = `${this.getWidgetKey()}:scan:${readId}:${name}`;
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
        this.updateDbFile(fileName, db);
    }

    /** A removed record may need an IOC lookup. A newly supplied one can replace a pending IOC lookup. */
    private updateDbFile = (fileName: string, db?: Record<string, any>[]) => {
        const affected = new Set<string>();
        for (const records of [this.dbFiles[fileName] ?? [], db ?? []]) {
            for (const record of records) {
                const name = this.getDbRecordName(record);
                const node = this.networkData.getNode(name);
                // what came from the IOC stays, only an open request for it is replaced
                const isLive = node?.source === "IOC" && node.typeText !== undefined;
                if (record.RTYP && record.RTYP !== "*" && !isLive && this._expansions.has(name)) affected.add(name);
            }
        }
        if (db === undefined) delete this.dbFiles[fileName];
        else this.dbFiles[fileName] = db;
        this.forceUpdateConfigPage();
        if (affected.size > 0) void this.expandAgain([...affected], db === undefined);
    }

    /** Show the present links of these records. The other nodes keep their places. */
    private expandAgain = async (names: string[], fileRemoved: boolean) => {
        for (const name of names) {
            this.networkData.collapseNode(name);
            this._expansions.delete(name);
        }
        // Removing an offline file must not initiate new network reads for its records.
        const replacements = fileRemoved ? names.filter(this.findDbRecord) : names;
        await Promise.all(replacements.map(this.expandNode));
        this.networkData.removeUnusedNodes(name => this._expansions.has(name));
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

    processChannelNames() {
        super.processChannelNames(true, [...this._additionalChannels]);
    }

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
        const preset = this.getChannelNamesLevel0()[0];
        const first = preset?.trim() ? preset : this._additionalChannels.values().next().value ?? preset;
        result.channelNames = first === undefined ? [] : [first];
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
