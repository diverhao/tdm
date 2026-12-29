import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { copyText } from "../../global/copyText";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { PvMonitorSidebar } from "./PvMonitorSidebar";
import { compareSampleTimes, parseMaxLineNum, PvMonitorLog, type type_PvMonitorLine, type type_PvMonitorSample } from "./PvMonitorLog";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { useChannelNameHint } from "../../helperWidgets/ChannelNameHint/useChannelNameHint";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary"
import { Table } from "../../helperWidgets/Table/Table";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { Log } from "../../../common/Log";
import { defaultPvMonitorTdl, type_PvMonitor_tdl } from "../../../common/types/type_widget_tdl";
import { EpicsDate } from "../../../common/EpicsDate";
import { ChannelProtocol } from "../../../common/Epics";
import { defaultFontSize } from "../../../common/GlobalVariables";
import type { RendererChannel } from "../../channel/ChannelsManager";

/** Read while this channel still holds the sample, including the merged time stamp of a partial PVA update. */
function readSample(channelName: string, channel: RendererChannel | undefined): type_PvMonitorSample | undefined {
    if (!channel?.isConnected()
        || (channel.protocol === ChannelProtocol.CA && !channel.hasMonitorData())
        || (channel.protocol === ChannelProtocol.PVA && channel.hasNoSample())) {
        return undefined;
    }
    const ns = channel.protocol === ChannelProtocol.CA ? channel.getDbrData().nanoSeconds
        : channel.protocol === ChannelProtocol.PVA ? channel.getPvaFieldData("timeStamp.nanoseconds") : 0;
    return { channelName, time: channel.getTimeStamp(), subMillisecond: typeof ns === "number" ? ns % 1_000_000 : undefined };
}

/** A sample of one of several PVs, until those of the other ones have arrived. */
type type_formulaSample = {
    sample: type_PvMonitorSample;
    /** The log follows the time stamps, but the samples of one PV never change places, whatever its clock does. */
    order: type_PvMonitorSample;
    /** What the formula gets from this PV. It can have several names in it, for example "A", "ca://A" and "A.SEVR". */
    values: [string, unknown][];
    isAfterGap: boolean;
};

export class PvMonitor extends BaseWidget {
    // 2 columns: time stamp and data
    private readonly _table: Table;
    _ElementTableCell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;
    _ElementTableLine: ({ children, additionalStyle, lineIndex }: any) => React.JSX.Element;
    _ElementTableHeaderResizer: ({ columnIndex }: any) => React.JSX.Element;
    _ElementLinesInView: Table["_ElementLinesInView"];
    // these examples are shown until the display is operated for the first time
    private readonly _log = new PvMonitorLog([{ time: "123", contents: "ABC" }, { time: "456", contents: "DEF" }, { time: "789", contents: "GHI" }]);
    showSettings: boolean = false;
    /** The new samples for a formula of several PVs. They arrive one PV after the other. */
    private readonly _formulaSamples: type_formulaSample[] = [];
    /** The values with which this formula was calculated last, by the names in it. */
    private readonly _operands = new Map<string, unknown>();
    /** Some samples of these PVs are missing before their next one. */
    private readonly _incompleteNames = new Set<string>();
    /** The user has cleared the log, it goes on with the next sample. */
    private _isWaitingForSample = false;

    constructor(widgetTdl: type_PvMonitor_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._table = new Table([this.getStyle()["fontSize"] * 15, 200], this);

        this._ElementTableCell = this.getTable().getElementTableCell();
        this._ElementTableLine = this.getTable().getElementTableLine();
        this._ElementTableHeaderResizer = this.getTable().getElementTableHeaderResizer();
        this._ElementLinesInView = this.getTable().getElementLinesInView();
    }

    // -------------------------------- log ------------------------------------

    clearLog = () => {
        this._isWaitingForSample = false;
        this.getLog().clear();
        this.getTable().clearSelectedLines();
        this.getTable().dataOffset = 0;
    }

    /** Remove the lines above the buffer limit. The same data stays selected. */
    private trimLog = () => {
        const count = this.getLog().trim(this.getText()["maxLineNum"]);
        if (count > 0) {
            this.getTable().dropOldestLines(count);
            this.getTable().dataOffset += count;
        }
    }

    /** The PV whose samples are logged. For a formula these are all its PVs, each sample gives a new result. */
    private getLoggedNames = (): string[] => {
        return this.getFormulaPvNames() ?? this.getChannelNames().slice(0, 1);
    }

    /** A cached formula result first became possible when the last of its operands arrived. */
    private logValue = (channelName: string, initial = false) => {
        const channels = g_widgets1.getChannelsManager();
        const channel = channels.findChannel(channelName);
        if (!channel) return;
        let sample = readSample(channelName, channel);
        const formula = this.getFormulaPvNames();
        if (initial && formula) {
            for (const name of formula.slice(1)) {
                const other = readSample(name, channels.findChannel(name));
                if (other && (!sample || compareSampleTimes(other, sample) > 0)) sample = other;
            }
        }
        if (!sample) return;
        const value = formula === undefined
            ? (channels.isSeverityView(channelName, channel) ? channel.getSeverityStr() : channels.getWidgetValue(channelName))
            : (this._hasFirstChannelValue() ? this._getFirstChannelValue() : undefined);
        if (value !== undefined) this.getLog().record(sample, value, initial);
    }

    /** The logged names of a PV, a formula can have several for the same one. The PVs of the rules have none. */
    private findLoggedNames = (channelKey: string): string[] => {
        const channels = g_widgets1.getChannelsManager();
        return this.getLoggedNames().filter(name => channels.keyFor(name) === channelKey);
    }

    private hasSeveralNames = () => this.getLoggedNames().length > 1;

    /** Called before a sample if some are missing before it. */
    mapMissingSamples = (channelKey: string) => {
        const [channelName] = this.findLoggedNames(channelKey);
        if (channelName === undefined) {
            return;
        }
        if (this.hasSeveralNames()) {
            this._incompleteNames.add(channelName);
        } else {
            this.getLog().addNote("Some values are missing here.");
        }
    }

    /** Called for each sample, while the channel holds it. */
    logSample = (channelKey: string) => {
        try {
            const channelNames = this.findLoggedNames(channelKey);
            if (channelNames.length === 0) {
                return;
            }
            if (this.hasSeveralNames()) {
                this.keepSample(channelNames);
                return;
            }
            this.logValue(channelNames[0]);
        } catch (e) {
            Log.error(e);
        }
    }

    /** @param channelNames the names of the PV in the formula */
    private keepSample = (channelNames: string[]) => {
        const channels = g_widgets1.getChannelsManager();
        const [channelName] = channelNames;
        const sample = readSample(channelName, channels.findChannel(channelName));
        if (!sample) return;
        const previous = this._formulaSamples.findLast(item => item.sample.channelName === channelName)?.order;
        this._formulaSamples.push({
            sample,
            order: previous && compareSampleTimes(previous, sample) > 0 ? previous : sample,
            values: channelNames.map(name => [name, channels.getWidgetValue(name, true)]),
            isAfterGap: this._incompleteNames.delete(channelName),
        });
    }

    /** Each new sample gives a line with the result for the values that all PVs had at its time. */
    private logFormulaSamples = () => {
        // the other PVs can have got a value without a sample, with their metadata
        const newNames = new Set(this._formulaSamples.flatMap(({ values }) => values.map(([name]) => name)));
        this.readOperands(this.getLoggedNames().filter(name => !newNames.has(name)));
        for (const { sample, values, isAfterGap } of this._formulaSamples.splice(0).sort((a, b) => compareSampleTimes(a.order, b.order))) {
            if (isAfterGap) {
                this.getLog().addNote(`Some values of ${sample.channelName} are missing here.`);
            }
            values.forEach(([name, value]) => this._operands.set(name, value));
            const result = this.calculateFormulaWith(name => this._operands.get(name));
            if (result !== undefined) {
                this.getLog().record(sample, result);
            }
        }
    }

    /** The value that a PV had before it was lost does not count any more. */
    handleChannelDisconnected() {
        this.readOperands();
    }

    private readOperands = (names = this.getLoggedNames()) => {
        for (const name of names) {
            this._operands.set(name, g_widgets1.getChannelsManager().getWidgetValue(name, true));
        }
    }

    /** @param channelKeys the channels that have new data */
    mapDbrDataWitNewData = (channelKeys: string[]) => {
        channelKeys.forEach(this.logSample);
        if (this._formulaSamples.length > 0) {
            this.logFormulaSamples();
        }
        this.trimLog();
    }

    /** If the window already monitors the PV for another widget, no sample comes for this log until the PV changes. */
    private logPresentValue = () => {
        try {
            const [channelName] = this.getLoggedNames();
            const isAtStart = this.getLog().getLines().length === 0 && !this._isWaitingForSample;
            if (isAtStart && channelName !== undefined) this.logValue(channelName, true);
        } catch (e) {
            Log.error(e);
        }
    }

    // ------------------------------ channel ----------------------------------

    /** Show the values of another PV. */
    private setChannel = (channelName: string) => {
        const channels = g_widgets1.getChannelsManager();
        // disconnect the old channel softly and clean up data
        channels.destroyWidgetChannels(this.getWidgetKey());
        this.clearLog();

        this.getChannelNamesLevel0().splice(0, Infinity, channelName);
        this.processChannelNames();

        // a formula can have more than one PV, or none
        channels.connectAllChannels([this.getWidgetKey()]);
        // the window may already monitor them for another widget
        this._operands.clear();
        this.readOperands();
        this.redraw();
    }

    private redraw = () => {
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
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
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this._sidebar?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    // Text area and resizers
    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={this.getElementBodyRawStyle()} >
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
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: "hidden",
                    whiteSpace: this.getAllText().wrapWord ? "normal" : "pre",
                    justifyContent: this.getAllText().horizontalAlign,
                    alignItems: this.getAllText().verticalAlign,
                    fontFamily: this.getAllStyle().fontFamily,
                    fontSize: this.getAllStyle().fontSize,
                    fontStyle: this.getAllStyle().fontStyle,
                    fontWeight: this.getAllStyle().fontWeight,
                    outline: this._getElementAreaRawOutlineStyle(),
                    color: this.getAllStyle()["color"],
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementPvMonitor></this._ElementPvMonitor>
                {this.showSettings && !g_widgets1.isEditing() ? <this._ElementSettings></this._ElementSettings> : null}
                {g_widgets1.isEditing() === true ? <this._ElementMask></this._ElementMask> : null}
            </div>
        );
    };

    _ElementMask = () => {
        return (
            <div style={{
                width: "100%",
                height: "100%",
                position: "absolute",
                backgroundColor: "rgba(255,0,0,0)",
            }}>

            </div>
        )
    }

    _ElementPvMonitor = () => {
        const tableRef = React.useRef<HTMLDivElement>(null);
        const [, forceUpdate] = React.useState({});
        this.getTable().updateForceUpdateTableFunc(() => {
            forceUpdate({});
        });
        this.getTable().lineHeight = 1.5 * Math.max(defaultFontSize, this.getAllStyle()["fontSize"]);
        this.logPresentValue();

        // when the widget is drawn anew, for example because it was selected, show the last lines if they almost fit
        React.useLayoutEffect(() => {
            const table = tableRef.current;
            if (table !== null && table.scrollHeight - table.clientHeight < this.getAllStyle()["fontSize"] * 3) {
                table.scrollTop = table.scrollHeight;
            }
        }, []);

        return (
            <div
                ref={tableRef}
                inert={this.showSettings || g_widgets1.isEditing()}
                style={{
                    width: "100%",
                    height: "100%",
                    fontFamily: this.getAllStyle()["fontFamily"],
                    fontSize: this.getAllStyle()["fontSize"],
                    fontWeight: this.getAllStyle()["fontWeight"],
                    fontStyle: this.getAllStyle()["fontStyle"],
                    display: 'inline-flex',
                    flexDirection: "column",
                    flexWrap: "nowrap",
                    justifyContent: "flex-start",
                    alignItems: "flex-start",
                    overflowY: "scroll",
                    overflowX: "auto",
                    boxSizing: "border-box",
                    paddingLeft: 10,
                    paddingRight: 10,
                    paddingBottom: 10,
                }}>
                <div style={{
                    width: "100%",
                    minWidth: this.tableWidth(),
                    position: "sticky",
                    top: 0,
                    backgroundColor: "rgba(255, 255, 255,1)",
                    boxSizing: "border-box",
                    paddingBottom: 5,
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "flex-start",
                    alignItems: 'center',
                }}>
                    <this._ElementTitle></this._ElementTitle>
                    <div style={{
                        width: "100%",
                        height: 5,
                        borderTop: "solid 3px rgba(180, 180, 180, 1)",
                    }}></div>
                    {/* header line */}
                    <this._ElementTableLine>
                        {/* Time Stamp */}
                        <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between" }}>
                            {/* content */}
                            Time
                            {/* resizer */}
                            <this._ElementTableHeaderResizer columnIndex={0}></this._ElementTableHeaderResizer>
                        </this._ElementTableCell>
                        {/* Contents */}
                        <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between" }}>
                            Value
                            {/* resizer */}
                            <this._ElementTableHeaderResizer columnIndex={1}></this._ElementTableHeaderResizer>
                        </this._ElementTableCell>
                    </this._ElementTableLine>
                </div>
                {/* content lines */}
                <this._ElementLinesInView
                    scrollRef={tableRef}
                    lineCount={this.getLog().getLines().length}
                    drawLine={this.drawLine}
                ></this._ElementLinesInView>
            </div >
        )
    }

    /** Keep the header and row backgrounds over both columns while scrolling horizontally. */
    private tableWidth = () => this.getTable().columnWidths[0] + this.getTable().columnWidths[1];

    private drawLine = (lineIndex: number) => {
        const { time, contents } = this.getLog().getLines()[lineIndex];
        return (
            <this._ElementTableLine
                key={lineIndex + this.getTable().dataOffset}
                lineIndex={lineIndex}
                additionalStyle={{ minWidth: this.tableWidth() }}
            >
                {/* Time Stamp */}
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between" }}>
                    {time}
                </this._ElementTableCell>
                {/* Contents */}
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between" }}>
                    {contents}
                </this._ElementTableCell>
            </this._ElementTableLine>
        )
    }

    _ElementTitle = () => {
        const inputRef = React.useRef<HTMLInputElement>(null);
        const formElementRef = React.useRef<HTMLFormElement>(null);
        const [channelName, setChannelName] = React.useState(this.getChannelNamesLevel0()[0] ?? "");

        const submit = (newChannelName: string) => {
            if (this.showSettings || g_widgets1.isEditing()) return;
            channelNameHint.hide();
            setChannelName(newChannelName);
            this.setChannel(newChannelName);
            inputRef.current?.blur();
        }

        const channelNameHint = useChannelNameHint(() => {
            const rectForm = formElementRef.current?.getBoundingClientRect();
            return rectForm && {
                left: 0,
                top: rectForm.height + 5,
                width: rectForm.width - 5,
                maxHeight: 200,
            };
        }, submit);

        const setTextColor = (color: string) => {
            if (inputRef.current !== null) {
                inputRef.current.style["color"] = color;
            }
        };

        return (
            <div style={{
                width: "100%",
                fontSize: this.getAllStyle()["fontSize"] * 2,
                display: "inline-flex",
                flexDirection: "row",
                justifyContent: "flex-start",
                alignItems: "center",
                paddingBottom: 5,
                paddingTop: 10,
            }}>
                <div>PV Monitor for </div>
                <form
                    ref={formElementRef}
                    spellCheck={false}
                    style={{
                        width: "100%",
                        flexGrow: 1,
                        backgroundColor: "yellow",
                        position: "relative",
                    }}
                    onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                        event.preventDefault();
                        submit(channelName);
                    }}
                >
                    <input
                        ref={inputRef}
                        style={{
                            fontSize: this.getAllStyle()["fontSize"] * 2,
                            backgroundColor: "rgba(0,0,0,0)",
                            border: "none",
                            outline: "none",
                            width: "100%",
                        }}
                        type="text"
                        name="channelName"
                        value={channelName}
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                            setChannelName(event.target.value);
                            channelNameHint.search(event.target.value);
                        }}
                        onMouseEnter={() => {
                            setTextColor("rgba(255, 0, 0, 1)");
                        }}
                        onMouseLeave={() => {
                            if (document.activeElement !== inputRef.current) {
                                setTextColor("rgba(0, 0, 0, 1)");
                            }
                        }}
                        // must use enter to change the value
                        onBlur={() => {
                            channelNameHint.hide();
                            setTextColor("rgba(0, 0, 0, 1)");
                            setChannelName(this.getChannelNamesLevel0()[0] ?? "");
                        }}
                        onFocus={() => {
                            setTextColor("rgba(255, 0, 0, 1)");
                        }}
                    />

                    {channelNameHint.element}
                </form>
            </div>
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
            this.trimLog();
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

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // -------------------- context menu ----------------

    mouseEventInsideTable = (_pointerX: number, _pointerY: number) => {
        return true;
    }

    private getSelectedLines = () => {
        return this.getLog().pick(this.getTable().selectedLines);
    }

    private saveLines = (lines: readonly type_PvMonitorLine[]) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        if (displayWindowClient.getMainProcessMode() === "web") {
            const blob = new Blob([JSON.stringify(lines, null, 4)], { type: 'text/json' });
            const suggestedName = `PvMonitor-data-${EpicsDate.fromNow().toString()}.json`;
            void displayWindowClient.getDisplayWindowFile().downloadData(blob, suggestedName, 'PV Monitor data', "application/json", [".json"]);
        } else {
            displayWindowClient.getIpcManager().sendFromRendererProcess("save-data-to-file",
                {
                    displayWindowId: displayWindowClient.getWindowId(),
                    data: [...lines],
                    preferredFileTypes: ["json"],
                    fileName: "",
                }
            )
        }
    }

    mouseRightButtonDownContextMenuActions: {
        "Copy selected data": any,
        "Copy all data": any,
        "Save selected data": any
        "Save all data": any,
        "Unselect data": any,
        "Clear data": any,
        "Set buffer limit": any,
    } = {
            "Copy selected data": () => {
                void copyText(JSON.stringify(this.getSelectedLines(), null, 4));
            },
            "Copy all data": () => {
                void copyText(JSON.stringify(this.getLog().exportLines(), null, 4));
            },
            "Save selected data": () => {
                const lines = this.getSelectedLines();
                if (lines.length > 0) {
                    this.saveLines(lines);
                }
            },
            "Save all data": () => {
                this.saveLines(this.getLog().exportLines());
            },
            "Unselect data": () => {
                this.getTable().clearSelectedLines();
                this.redraw();
            },
            "Clear data": () => {
                this.clearLog();
                this._isWaitingForSample = true;
                this.redraw();
            },
            "Set buffer limit": () => {
                this.showSettings = true;
                this.redraw();
            },
        };

    // --------------------- getters -------------------------

    getTable = () => {
        return this._table;
    }

    getLog = () => {
        return this._log;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_PvMonitor_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultPvMonitorTdl.type);
        return structuredClone({
            ...defaultPvMonitorTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = PvMonitor.generateDefaultTdl;

    // static method for generating a widget tdl with external PV name
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_PvMonitor_tdl => {
        const result = this.generateDefaultTdl();
        result.channelNames = utilityOptions.channelNames as string[];
        result["style"]["left"] = 0;
        result["style"]["top"] = 0;
        return result;
    };

    // --------------------- sidebar --------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new PvMonitorSidebar(this);
        }
    }

    // ------------------------- life cycle -------------------------

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        this.clearLog();
        this._operands.clear();
    }
}
