import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { CA_STRING_BYTES, Channel_ACCESS_RIGHTS, Channel_DBR_TYPE, channelPrefixes, ChannelProtocol } from "../../../common/Epics";
import { g_widgets1 } from "../../global/GlobalVariables";
import { copyText } from "../../global/copyText";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { BaseWidget, textWithoutValue } from "../BaseWidget/BaseWidget";
import { isPvLink } from "../ChannelGraph/channelLinks";
import { ProbeSidebar } from "./ProbeSidebar";
import { canEditDraft, clearSelection, describeTarget, editDraft, findShownValue, otherPvProblem, startDraft, submitDraft, type type_valueDraft, useDraft, useFirstClick } from "../valueDraft";
import { useChannelNameHint } from "../../helperWidgets/ChannelNameHint/useChannelNameHint";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { ElementRectangleButton, ElementRectangleButtonDefaultBackgroundColor, ElementRectangleButtonDefaultTextColor } from "../../helperWidgets/SharedElements/RectangleButton";
import { Log } from "../../../common/Log";
import { ElementJsonViewer } from "../../helperWidgets/SharedElements/JsonViewer";
import { mergePvaTypeAndData } from "./PvaHelper";
import { createRecordDefinition, getMenuText, type type_recordFieldValue } from "./recordDefinition";
import { type_Probe_tdl, defaultProbeTdl } from "../../../common/types/type_widget_tdl";
import { type_dbd_menus, type_dbd_records } from "../../../common/types/type_dbd";
import { Table } from "../../helperWidgets/Table/Table";
import { Dbd } from "../../../common/Dbd";
import { decodeText } from "../../channel/characterText";
import type { RendererChannel } from "../../channel/ChannelsManager";

/** How long to wait for the record type of a connected PV, in seconds. A PV that is not a record has none. */
const RECORD_TYPE_TIMEOUT = 10;

/** Seconds until a PV that did not connect, or a record that did not tell its type, is asked again. */
const CONNECTION_RETRY_DELAY = 5;

// Leave space for Copy in the default 500 px window. The action rows can wrap their links.
const valueCellStyle: React.CSSProperties = { minWidth: 120, flex: 1 };
const actionCellStyle: React.CSSProperties = { ...valueCellStyle, whiteSpace: "normal" };
const actionLineStyle: React.CSSProperties = { height: "auto", maxHeight: "none" };

/** A field of the probed record that can be read. */
type type_recordField = {
    name: string;
    channelName: string;
    /** position among all fields of the record type */
    index: number;
    /** the choices, empty if it is not a menu */
    menu: string[];
    defaultValue: string | number;
    isLink: boolean;
    /** The channel has the text as an array of characters, so that also a long one is complete. */
    isFullText: boolean;
};

export class Probe extends BaseWidget {
    private _dbd: Dbd = new Dbd({}, {});
    private _recordFields: type_recordField[] = [];
    // the IOC of the present record sends texts also as arrays of characters
    private _hasFullTextFields: boolean = false;
    private readonly _basicInfoData: Record<string, string> = {};
    /** goes up when another PV is probed and when the record type is read again, an older call must not go on */
    private probeGeneration = 0;
    /** readRecordType() waits until the PV is connected */
    private waitsForPv = false;
    private readonly _metaRequests = new Map<RendererChannel, Promise<boolean | undefined>>();

    _Table: Table;
    _Line: ({ children, additionalStyle, lineIndex, selectable }: any) => React.JSX.Element;
    _Cell: ({ children, columnIndex, additionalStyle }: any) => React.JSX.Element;

    constructor(widgetTdl: type_Probe_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        // 3 columns
        this._Table = new Table([150, 400, 50], this);
        this._Line = this._Table.getElementTableLine();
        this._Cell = this._Table.getElementTableCell();

        // a Probe window has an explicit size instead of "100%", so it follows the window
        this.registerUtilityWindowResizeCallback(() => {
            g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
            g_flushWidgets();
        })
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
                <div style={this.getElementBodyRawStyle()}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        this.extractBasicInfo();

        const padding = g_widgets1.getRoot().getDisplayWindowClient().getIsUtilityWindow() ? 15 : 0;

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    flexDirection: "column",
                    paddingBottom: 0,
                    overflow: "auto",
                    padding: padding,
                    boxSizing: "border-box",
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementProbe />
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementProbe = () => {

        if (g_widgets1.isEditing() === true) {
            return (
                <div
                    style={{
                        position: "relative",
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        width: "100%",
                        fontSize: 25,
                    }}
                >
                    <div>
                        <b>Probe&nbsp;&nbsp;</b>
                    </div>
                </div>
            );
        }

        const [filterValue, setFilterValue] = React.useState("");

        return (
            <div>
                <this._ElementTitle />
                <this._ElementBasics></this._ElementBasics>
                <this._ElementPvaData />
                <this._ElementFieldsTitle />
                <this._ElementFilter filterValue={filterValue} setFilterValue={setFilterValue} />
                <this._ElementFields filterValue={filterValue} />
                <this._ElementCopyAllButton />
            </div>
        )
    }

    _ElementTitle = () => {
        const [channelName, setChannelName] = React.useState(this.getChannelNames()[0] ?? "");
        const formElementRef = React.useRef<HTMLFormElement>(null);

        const channelNameHint = useChannelNameHint(() => {
            const rectForm = formElementRef.current?.getBoundingClientRect();
            return rectForm && {
                left: 0,
                top: rectForm.height + 5,
                width: rectForm.width - 5,
                maxHeight: 400,
            };
        }, (selectedName: string) => {
            channelNameHint.hide();
            setChannelName(selectedName);
            void this.newProbe(selectedName);
        });

        return (
            <div
                style={{
                    position: "relative",
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    width: "100%",
                    fontSize: 25,
                }}
            >
                <div>
                    <b>Probe&nbsp;for&nbsp;</b>
                </div>
                <div
                    style={{
                        flexGrow: 1,
                    }}
                >
                    <form
                        ref={formElementRef}
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (channelName === this.getChannelNames()[0]) {
                                this.probePresentChannel();
                            } else {
                                void this.newProbe(channelName);
                            }
                            (event.currentTarget.elements[0] as HTMLInputElement).blur();
                        }}
                        style={{
                            fontSize: 25,
                            backgroundColor: "rgba(255,255,0,0)",
                            width: "100%",
                            fontFamily: "bold",
                        }}
                    >
                        <this._ElementPvInput
                            value={channelName}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                                setChannelName(event.target.value);
                                channelNameHint.search(event.target.value);
                            }}
                            onBlur={() => {
                                channelNameHint.hide();
                                setChannelName(this.getChannelNames()[0] ?? "");
                            }}
                        />
                        {channelNameHint.element}
                    </form>
                </div>
            </div>
        );
    };

    /**
     * React component for channel name input in title, it is part of _ElementTitle
     */
    _ElementPvInput = ({ onChange, value, onBlur }: {
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => void,
        value: string,
        onBlur: () => void,
    }) => {
        const refElement = React.useRef<HTMLInputElement>(null);
        return (
            <input
                ref={refElement}
                type="text"
                name="channelName"
                placeholder="PV Name"
                spellCheck={false}
                style={{
                    fontSize: 25,
                    backgroundColor: "rgba(0, 0, 0, 0)",
                    border: "none",
                    outline: "none",
                    width: "100%",
                    fontWeight: "bold",
                    textOverflow: "ellipsis",
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                }}
                value={value}
                onFocus={() => {
                    if (refElement.current !== null) {
                        refElement.current.style["color"] = "red";
                        refElement.current.select();
                    }
                }}
                onBlur={() => {
                    clearSelection();
                    if (refElement.current !== null) {
                        refElement.current.style["color"] = "rgba(0,0,0,1)";
                    }
                    onBlur();
                }}
                onMouseEnter={() => {
                    if (refElement.current !== null) {
                        refElement.current.style["color"] = "rgba(255, 0, 0, 1)";
                    }
                }}
                onMouseLeave={() => {
                    if (refElement.current !== null && document.activeElement !== refElement.current) {
                        refElement.current.style["color"] = "rgba(0, 0, 0, 1)";
                    }
                }}
                onChange={onChange}
            >
            </input>
        )
    };

    /**
     * Basics section of the Probe UI.
     *
     * Renders a three-column table (Property / Value / Copy) whose rows
     * are derived from {@link _basicInfoData} (populated by
     * {@link extractBasicInfo}).  The "Value" row embeds an editable
     * {@link _ElementValueInputForm} so the user can write to the channel;
     * every other row displays a read-only string with a per-row Copy
     * button.
     *
     * Two special action rows are appended at the bottom:
     * - {@link _ElementLineProcess} — force-processes the record.
     * - {@link _ElementLineRecordGeneration} — generates an EPICS `.db`
     *   record definition from live data.
     */
    _ElementBasics = () => {
        const basicInfoData = this.getBasicInfoData();

        return (
            <div>
                <div>
                    <h3>Basics</h3>
                </div>

                {/* header line */}
                <this._Line selectable={false}>
                    <this._Cell columnIndex={0}>
                        <b>Property</b>
                    </this._Cell>
                    <this._Cell columnIndex={1} additionalStyle={valueCellStyle}>
                        <b>Value</b>
                    </this._Cell>
                    <this._Cell columnIndex={2}>
                    </this._Cell>
                </this._Line>

                {/* content lines */}
                {Object.entries(basicInfoData).map(([key, value]: [string, string], index: number) => {
                    return (
                        <this._Line key={`basics-${index}`} lineIndex={index} selectable={false}>
                            <this._Cell columnIndex={0}>
                                {key}
                            </this._Cell>
                            <this._Cell columnIndex={1} additionalStyle={valueCellStyle}>
                                {key === "Value" ?
                                    <this._ElementValueInputForm currentText={value} />
                                    : value
                                }
                            </this._Cell>
                            <this._Cell columnIndex={2}>
                                <ElementRectangleButton
                                    paddingLeft={3}
                                    paddingRight={3}
                                    paddingTop={1}
                                    paddingBottom={1}
                                    defaultBackgroundColor={"rgba(0,0,0,0)"}
                                    defaultTextColor={"rgba(0,0,0,0)"}
                                    highlightBackgroundColor={ElementRectangleButtonDefaultBackgroundColor}
                                    highlightTextColor={ElementRectangleButtonDefaultTextColor}
                                    handleClick={() => {
                                        void copyText(Object.values(basicInfoData)[index]);
                                    }}
                                >
                                    Copy
                                </ElementRectangleButton>
                            </this._Cell>
                        </this._Line>
                    );
                })}
                <this._ElementLineProcess />
                <this._ElementLineRecordGeneration />
            </div>
        )
    }

    _ElementValueInputForm = ({ currentText }: { currentText: string }) => {
        const keyRef = React.useRef<HTMLInputElement>(null);
        // a typed value does not depend on the present one, so the PV need not be readable
        const canWrite = canEditDraft(this);
        const [draft, setDraft] = useDraft<type_valueDraft>(keyRef, canWrite);
        const [leaveBox, handleMouseDown] = useFirstClick(keyRef, draft);
        const text = draft?.text ?? currentText;
        const shownValue = findShownValue(this);

        const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            keyRef.current?.blur();
            if (draft !== undefined) {
                submitDraft(this, draft);
            }
        };

        // press escape key to blur input box
        React.useEffect(() => {
            const blurOnEscapeKey = (event: KeyboardEvent) => {
                if (event.key === "Escape") {
                    keyRef.current?.blur();
                }
            };
            document.addEventListener("keydown", blurOnEscapeKey);
            return () => {
                document.removeEventListener("keydown", blurOnEscapeKey);
            };
        }, []);

        const cursor = canWrite ? "text" : "not-allowed";
        const fontSize = this.getAllStyle()["fontSize"];

        return (
            <form
                onSubmit={handleSubmit}
                style={{
                    width: "100%",
                }}
            >
                <input
                    ref={keyRef}
                    style={{
                        outline: "none",
                        border: "none",
                        padding: 0,
                        margin: 0,
                        backgroundColor: draft === undefined ? "rgba(0,0,0,0)" : this.getAllText()["highlightBackgroundColor"],
                        fontSize: fontSize,
                        width: "90%",
                        textOverflow: "ellipsis",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        cursor: cursor,
                    }}
                    type="text"
                    name="value"
                    value={text}
                    readOnly={draft === undefined && !canWrite}
                    onMouseDown={handleMouseDown}
                    onFocus={() => {
                        if (canWrite) {
                            setDraft(startDraft(this, currentText, shownValue));
                        }
                        keyRef.current?.select();
                    }}
                    onChange={(event) => {
                        setDraft(editDraft(this, draft ?? startDraft(this, currentText, shownValue), event.target.value));
                    }}
                    onBlur={() => {
                        leaveBox();
                        setDraft(undefined);
                    }}
                />
            </form>
        );
    };

    /**
     * Table row that lets the user force-process the current record.
     *
     * Clicking the highlighted "here" text writes `1` to the channel's
     * `.PROC` field via the channel manager, which triggers the
     * record's processing routine on the IOC.
     *
     * Used inside {@link _ElementBasics}.
     */
    _ElementLineProcess = () => {
        return (
            <this._Line lineIndex={-1} selectable={false} additionalStyle={actionLineStyle}>
                <this._Cell columnIndex={0}>
                    Process
                </this._Cell>
                <this._Cell columnIndex={1} additionalStyle={actionCellStyle}>
                    <div>
                        Click<this._ElementHereLink onClick={() => { void this.processRecord(); }} />to process this channel
                    </div>
                </this._Cell>
            </this._Line>
        );
    };

    /**
     * Table row that lets the user generate an EPICS `.db` record
     * definition from the live field values.
     *
     * Provides two clickable links:
     * - **"here"** (full) — shows all fields, unchanged fields are commented out.
     * - **"here"** (short) — omits the fields at their default values.
     *
     * See {@link showRecordDefinition}.
     *
     * Used inside {@link _ElementBasics}.
     */
    _ElementLineRecordGeneration = () => {
        return (
            <this._Line lineIndex={-1} selectable={false} additionalStyle={actionLineStyle}>
                <this._Cell columnIndex={0}>
                    Record definition
                </this._Cell>
                <this._Cell columnIndex={1} additionalStyle={actionCellStyle}>
                    <div>
                        Click<this._ElementHereLink onClick={() => { this.showRecordDefinition(false); }} />to show the full record,
                        <this._ElementHereLink onClick={() => { this.showRecordDefinition(true); }} />
                        for short version.
                    </div>
                </this._Cell>
            </this._Line>
        );
    };

    private _ElementHereLink = ({ onClick }: { onClick: () => void }) => {
        const elementRef = React.useRef<HTMLSpanElement>(null);
        return (
            <span
                ref={elementRef}
                style={{
                    cursor: "pointer",
                }}
                onClick={onClick}
                onMouseEnter={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["outline"] = "solid 3px rgba(180, 180, 180, 1)";
                    }
                }}
                onMouseLeave={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["outline"] = "none";
                    }
                }}
            >&nbsp;here&nbsp;</span>
        );
    };

    /**
     * Collapsible JSON tree showing the raw PV Access data.
     *
     * Only rendered when the current channel uses the `pva` protocol.
     * Returns `null` for Channel Access channels or when the channel
     * cannot be found.
     *
     * The PVA type and data are merged via {@link mergePvaTypeAndData}
     * and displayed using {@link ElementJsonViewer}.  The PVA structure
     * type name (e.g. `"epics:nt/NTScalar:1.0"`) is shown in the header.
     */
    _ElementPvaData = () => {
        const channels = g_widgets1.getChannelsManager();
        const name = this.getChannelNames()[0];
        const pvaType = channels.getPvaType(name);
        if (!pvaType) return null;
        // the channel keeps its last data after the PV is gone
        const pvaData = channels.findChannel(name)?.isConnected() ? channels.getPvaData(name) : undefined;
        let jsonDataAndType: any = {};
        let jsonTypeName = "";
        if (pvaData !== undefined) {
            try {
                const dataAndTypeFull = mergePvaTypeAndData(pvaType, "", pvaData);
                jsonTypeName = dataAndTypeFull.key ?? "";
                jsonDataAndType = dataAndTypeFull.data;
            } catch (e) {
                Log.error(e);
            }
        }

        return (
            <div>
                <h3>PV Access Raw Data {jsonTypeName === "" ? "" : "( " + jsonTypeName + ")"}</h3>
                <ElementJsonViewer json={jsonDataAndType} topLevel={true} />
            </div>
        );
    };

    /**
     * Header and colour legend for the Fields section.
     *
     * Displays the "Fields" heading followed by a legend explaining the
     * colour coding used in {@link _ElementFields}:
     *
     * - **Grey** — read-only field (no write access).
     * - **Green** — menu-type field (selectable drop-down).
     * - **Blue** — link-type field (click to open a new Probe).
     * - **Red** — value differs from its default.
     */
    _ElementFieldsTitle = () => {
        return (
            <>
                <div>
                    <h3>Fields</h3>
                </div>
                <div>
                    <span style={{ color: "rgba(150, 150, 150, 1)" }}>GREY</span>: field is not writable
                </div>
                <div>
                    <span style={{ color: "rgba(46, 180, 64, 1.0)" }}>GREEN</span>: menu-type field, the value can be changed by selecting from the drop-down menu
                </div>
                <div>
                    <span style={{ color: "rgba(0,0,255,1)" }}>BLUE</span>: link-type field, clicking the blue text will open a new Probe window for the linked
                    PV
                </div>
                <div>
                    <span style={{ color: "rgba(255,0,0,1)" }}>RED</span>: field value is different from its default value
                </div>
                <div>&nbsp;</div>
            </>
        );
    };

    /**
     * Text input for filtering the displayed record fields.
     *
     * The user can type one or more space-separated tokens; a field is
     * shown if its name contains any of the tokens (case-insensitive
     * match performed in {@link _ElementFields}).
     *
     * @param filterValue - The current filter string.
     * @param setFilterValue - State setter to update the filter string.
     */
    _ElementFilter = ({ filterValue, setFilterValue }: {
        filterValue: string,
        setFilterValue: React.Dispatch<React.SetStateAction<string>>,
    }) => {
        const filterElementRef = React.useRef<HTMLInputElement>(null);
        return (
            <>
                <div>
                    Filter:
                    <input
                        ref={filterElementRef}
                        style={{
                            borderRadius: 0,
                            outline: "none",
                            border: "solid 1px rgba(0,0,0,1)",
                            marginLeft: 5,
                            fontSize: this.getAllStyle()["fontSize"],
                        }}
                        type="text"
                        onChange={(event) => {
                            event.preventDefault();
                            const newValue = event.target.value;
                            setFilterValue(newValue);
                        }}
                        value={filterValue}
                    ></input>
                </div>
                <div>&nbsp;</div>
            </>
        );
    };

    /**
     * List of all record fields for the current channel.
     *
     * Applies the space-separated filter from {@link _ElementFilter} to the
     * fields of the record type, and renders each field that has a value
     * as an {@link _ElementTableLineField} row.
     *
     * Menu-type fields are rendered with a drop-down selector; link-type
     * fields are clickable and open a new Probe window for the linked PV.
     *
     * @param filterValue - The current filter string used to match field
     *   names (space-separated tokens, matched case-insensitively).
     */
    _ElementFields = ({ filterValue }: { filterValue: string }) => {
        const filterWords = filterValue.trim().toUpperCase().split(/\s+/);
        return (
            <div>
                {this._recordFields.map((field: type_recordField) => {
                    if (!filterWords.some(word => field.name.includes(word))) {
                        return null;
                    }
                    const value = this.getFieldValue(field);
                    if (value === undefined) {
                        return null;
                    }
                    return (
                        <this._ElementTableLineFieldMemo
                            key={field.channelName}
                            field={field}
                            value={value}
                            isDefault={this.isDefaultValue(field, value)}
                            accessRight={this.getFieldAccessRight(field)}
                            choices={JSON.stringify(this.getMenuChoices(field))}
                        ></this._ElementTableLineFieldMemo>
                    )
                })}
            </div>
        );
    };

    /**
     * One field of the record with its value. The value can be edited if the field is writable.
     *
     * @param choices of a menu field, as JSON: the field is drawn again when the text is another one
     */
    _ElementTableLineField = ({ field, value, isDefault, accessRight, choices }: {
        field: type_recordField,
        value: string | number | string[] | number[],
        isDefault: boolean,
        accessRight: Channel_ACCESS_RIGHTS,
        choices: string,
    }) => {
        const { name, channelName, index, isLink, isFullText } = field;
        const menu: string[] = JSON.parse(choices);
        const valueElementRef = React.useRef<HTMLInputElement>(null);
        const canWrite = accessRight === Channel_ACCESS_RIGHTS.READ_WRITE;
        const [draft, setDraft] = useDraft<type_valueDraft>(valueElementRef, canWrite);
        const valueText = `${value}`;
        const text = draft?.text ?? valueText;
        const startFieldDraft = () => startDraft(this, valueText, g_widgets1.getChannelsManager().getWidgetValue(channelName, true), channelName);

        const isMenu = menu.length > 0;
        const fieldNameColor = isMenu ? "rgba(46, 180, 64, 1.0)" : isLink ? "rgba(0,0,255,1)" : "rgba(0,0,0,1)";
        const valueColor = isDefault ? accessRight > Channel_ACCESS_RIGHTS.READ_ONLY ? "rgba(0,0,0,1)" : "rgba(150, 150, 150, 1)" : "rgba(255,0,0,1)";

        return (
            <this._Line lineIndex={index} selectable={false}>
                <this._Cell columnIndex={0} additionalStyle={{
                    cursor: isLink ? "pointer" : "default",
                    color: fieldNameColor,
                }}>
                    <div
                        onClick={() => {
                            if (isLink && typeof value === "string") {
                                this.probeLink(value, isFullText);
                            }
                        }}
                    >
                        {name}
                    </div>
                </this._Cell>
                <this._Cell columnIndex={1} additionalStyle={valueCellStyle}>
                    {!isMenu ? (
                        // input value
                        <form
                            onSubmit={(event) => {
                                event.preventDefault();
                                if (!draft) return;
                                if (this.getFieldAccessRight(field) !== Channel_ACCESS_RIGHTS.READ_WRITE) {
                                    this.showWriteProblem(channelName, "the PV is read-only");
                                } else if (draft.target !== describeTarget(channelName)) {
                                    this.showWriteProblem(channelName, otherPvProblem);
                                } else if (isFullText) {
                                    void this.putText(channelName, text);
                                } else {
                                    // Several states can have the same label. Preserve the index behind the original text.
                                    const input = text === draft.shown.text ? draft.shown.value ?? text : text;
                                    this.putInput(channelName, input);
                                }
                                // show the value of the record again, it changes when the IOC has accepted the text
                                setDraft(undefined);
                            }}
                        >
                            <input
                                ref={valueElementRef}
                                onMouseEnter={() => {
                                    if (valueElementRef.current !== null && !canWrite) {
                                        valueElementRef.current.style["cursor"] = "not-allowed";
                                    }
                                }}
                                onMouseLeave={() => {
                                    if (valueElementRef.current !== null) {
                                        valueElementRef.current.style["cursor"] = "default";
                                    }
                                }}
                                style={{
                                    outline: "none",
                                    border: "none",
                                    padding: 0,
                                    margin: 0,
                                    backgroundColor: "rgba(0,0,0,0)",
                                    fontSize: this.getAllStyle()["fontSize"],
                                    width: "90%",
                                    color: valueColor,
                                    cursor: canWrite ? "default" : "not-allowed",
                                }}
                                type="text"
                                onFocus={() => {
                                    if (canWrite) {
                                        setDraft(startFieldDraft());
                                    }
                                }}
                                onChange={(event) => {
                                    setDraft(editDraft(this, draft ?? startFieldDraft(), event.target.value, channelName));
                                }}
                                onBlur={() => {
                                    // text that was not sent is dropped
                                    setDraft(undefined);
                                }}
                                readOnly={draft === undefined && !canWrite}
                                value={text}
                            ></input>
                        </form>
                    ) : (
                        // menu choices
                        <select
                            style={{
                                fontSize: this.getAllStyle()["fontSize"],
                                padding: 0,
                                margin: 0,
                                border: "none",
                                outline: "none",
                                backgroundColor: "rgba(0,0,0,0)",
                                color: valueColor,
                                textIndent: 0,
                                WebkitAppearance: "none",
                                MozAppearance: "none",
                                appearance: "none",
                                cursor: canWrite ? "default" : "not-allowed",
                            }}
                            disabled={!canWrite}
                            onChange={(event) => {
                                // do not change the selection until the new data arrives
                                event.preventDefault();
                                this.putInput(channelName, event.target.value);
                            }}
                            // use "value={...}", do not use "select=true/false" in <option/>
                            value={valueText}
                        >
                            {menu.map((item: string, menuIndex: number) => {
                                return <option key={`${menuIndex}-${item}`} value={item}>{item}</option>;
                            })}
                            {/* without an option for the value the first choice would be shown, e.g. for an SSCN of 65535 */}
                            {menu.includes(valueText) ? null : <option key="value" value={valueText} hidden={true}>{valueText}</option>}
                        </select>
                    )}
                </this._Cell>
                <this._Cell columnIndex={2}>
                    <ElementRectangleButton
                        defaultBackgroundColor={"rgba(0,0,0,0)"}
                        defaultTextColor={"rgba(0,0,0,0)"}
                        paddingLeft={3}
                        paddingRight={3}
                        paddingTop={1}
                        paddingBottom={1}
                        highlightBackgroundColor={ElementRectangleButtonDefaultBackgroundColor}
                        highlightTextColor={ElementRectangleButtonDefaultTextColor}
                        handleClick={() => {
                            void copyText(JSON.stringify(value, null, 4));
                        }}
                    >
                        Copy
                    </ElementRectangleButton>
                </this._Cell>
            </this._Line>
        );
    };

    /** A record has 100 to 200 fields and only a few of them change at a time. */
    private _ElementTableLineFieldMemo = React.memo(this._ElementTableLineField);

    _ElementCopyAllButton = () => {
        return (
            <div
                style={{
                    paddingBottom: 20,
                    marginTop: 10,
                }}
            >
                <ElementRectangleButton
                    handleClick={() => {
                        const result: Record<string, unknown> = { ...this.getBasicInfoData() };
                        for (const field of this._recordFields) {
                            result[field.name] = this.getFieldValue(field);
                        }
                        void copyText(JSON.stringify(result, null, 4));
                    }}
                >
                    Copy All
                </ElementRectangleButton>
            </div>
        );
    };

    // ------------------------------ connection ------------------------------

    /**
     * Handle the `"request-epics-dbd-reply"` IPC message.
     *
     * Called once when the EPICS runtime becomes available. It initialises
     * the {@link Dbd} instance with the record-type and menu
     * definitions received from the main process, then kicks off a
     * {@link newProbe} call for the current channel (if any) when the
     * widget is in operating mode.
     *
     * In editing mode the DBD data is stored but no probe is started.
     *
     * @param result - The parsed DBD payload from the main process.
     * @param result.menus - Menu definitions keyed by menu name.
     * @param result.recordTypes - Record-type definitions keyed by record type name.
     */
    processDbd = (result: {
        menus: type_dbd_menus,
        recordTypes: type_dbd_records,
    }) => {
        this._dbd = new Dbd(result["recordTypes"], result["menus"]);

        if (!g_widgets1.isEditing()) {
            this.probePresentChannel();
        }
    }

    /** Probe the channel that is in the TDL. Its name keeps the macros, because it is saved again. */
    private probePresentChannel = () => {
        // The channel may have been removed in the sidebar. Reset the old readings in that case, too.
        void this.newProbe();
    }

    /**
     * Show another PV.
     *
     * The base channel is connected even when it has no CA record fields. The fields follow when the
     * record type is known, which may be much later if the IOC is not running yet.
     */
    newProbe = async (newChannelName?: string) => {
        this.probeGeneration++;
        this.waitsForPv = false;
        const channels = g_widgets1.getChannelsManager();
        const widgetKey = this.getWidgetKey();

        try {
            for (const key of Object.keys(this.getBasicInfoData())) delete this.getBasicInfoData()[key];
            if (newChannelName !== undefined) this.getChannelNamesLevel0().splice(0, Infinity, newChannelName);
            this.processChannelNames();
            const name = this.getChannelNamesLevel3()[0];

            // keep the PV if it stays the same, otherwise it would be searched again
            const baseKey = channels.keyFor(name);
            for (const [key, channel] of channels.getChannels()) {
                if (key !== baseKey) channel.destroy(widgetKey);
            }
            const channel = name ? channels.connectChannel(name, widgetKey) : undefined;
            this.redraw();
            if (channel) await this.readRecordType(channel);
        } catch (error) {
            Log.error(`Failed to probe ${this.getChannelNamesLevel0()[0]}:`, error);
        }
    };

    /** Wait until a PV is connected. One request is enough, however often the user probes a PV that is away. */
    private requestMeta = (channel: RendererChannel) => {
        const pendingRequest = this._metaRequests.get(channel);
        if (pendingRequest !== undefined) {
            return pendingRequest;
        }
        const request = channel.getMeta().finally(() => this._metaRequests.delete(channel));
        this._metaRequests.set(channel, request);
        return request;
    }

    /** Read the record type as soon as the PV is connected, and show the fields of this type. */
    private readRecordType = async (channel: RendererChannel) => {
        const generation = ++this.probeGeneration;
        const channels = g_widgets1.getChannelsManager();
        const widgetKey = this.getWidgetKey();
        const recordName = this.getRecordName();
        if (!recordName) return;

        // the channel is released when this widget is removed, for example with the tab of an Embedded Display
        const isOutdated = () => generation !== this.probeGeneration || channels !== g_widgets1.getChannelsManager()
            || g_widgets1.isEditing() || !channel.getWidgetKeys().has(widgetKey);
        // Field monitors may reconnect before RTYP. Hide the old definition until both the type
        // and the new server's support for long strings are known. Keep the subscriptions for reuse.
        const wasRecord = this.getBasicInfoData()["Type"] !== undefined;
        if (wasRecord) {
            this.getBasicInfoData()["Type"] = "";
            this._recordFields = [];
        }
        this.waitsForPv = true;
        while (!channel.isConnected()) {
            // the request has no time limit, but it fails when the window loses its connection to the main process
            if (!await this.requestMeta(channel) && !isOutdated()) {
                await new Promise(resolve => setTimeout(resolve, CONNECTION_RETRY_DELAY * 1000));
            }
            if (isOutdated()) return;
        }
        this.waitsForPv = false;
        const caRecordName = `${channelPrefixes[ChannelProtocol.CA]}${recordName}`;
        const readType = async () => {
            const answer = await channels.readChannel(`${caRecordName}.RTYP`, widgetKey, RECORD_TYPE_TIMEOUT);
            return typeof answer === "string" && answer !== "" ? answer : undefined;
        };
        let type = await readType();
        while (wasRecord && type === undefined && !isOutdated()) {
            await new Promise(resolve => setTimeout(resolve, CONNECTION_RETRY_DELAY * 1000));
            if (isOutdated()) return;
            type = await readType();
        }
        if (isOutdated() || type === undefined) return;
        // an IOC that had them before the reconnection has them most likely again, it may only be busy
        const hasFullTextFields = await channels.hasFullTextFields(caRecordName, widgetKey, wasRecord && this._hasFullTextFields ? RECORD_TYPE_TIMEOUT : undefined);
        if (isOutdated()) return;
        this._hasFullTextFields = hasFullTextFields;
        this.getBasicInfoData()["Type"] = type;
        this.processChannelNames();
        // the record may have had another type before
        const fieldKeys = new Set(this._recordFields.map(field => channels.keyFor(field.channelName)));
        for (const [key, fieldChannel] of channels.getChannels()) {
            if (fieldChannel !== channel && !fieldKeys.has(key)) fieldChannel.destroy(widgetKey);
        }
        for (const field of this._recordFields) channels.connectChannel(field.channelName, widgetKey);
        this.redraw();
    };

    /** An IOC may come back with another type of record under the same name. */
    handleChannelDisconnected() {
        const channel = g_widgets1.getChannelsManager().findChannel(this.getChannelNamesLevel3()[0]);
        // the channels of the fields come here, too
        if (this.waitsForPv || !channel || channel.isConnected()) return;
        this.readRecordType(channel).catch(error => Log.error("Failed to read the record type again:", error));
    }

    /**
     * Process channel names for the Probe widget.
     *
     * Extends the base class implementation by the fields of the record, whose
     * channels are connected by {@link newProbe}.
     *
     * Fields of type `DBF_NOACCESS` are skipped because attempting to
     * connect to them causes a Channel Access server error.
     *
     * @override
     */
    processChannelNames = (): void => {
        super.processChannelNames();

        this._recordFields = [];
        const recordName = this.getRecordName();
        const rtyp = this.getRtyp();
        if (!recordName || !rtyp) {
            return;
        }
        const dbd = this.getDbd();
        dbd.getFieldNames(rtyp).forEach((name: string, index: number) => {
            const fieldType = dbd.getFieldType(rtyp, name);
            if (fieldType === "DBF_NOACCESS" || fieldType === "") {
                return;
            }
            const isLink = dbd.fieldIsLink(rtyp, name);
            const isFullText = this._hasFullTextFields && (isLink || fieldType === "DBF_STRING");
            this._recordFields.push({
                name: name,
                channelName: `${channelPrefixes[ChannelProtocol.CA]}${recordName}.${name}${isFullText ? "$" : ""}`,
                index: index,
                menu: dbd.getFieldMenu(rtyp, name),
                defaultValue: dbd.getFieldDefaultValue(rtyp, name),
                isLink: isLink,
                isFullText: isFullText,
            });
        });
    }

    private redraw = () => {
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        g_flushWidgets();
    }

    // -------------------------- basic information --------------------------

    /**
     * update the basic information
     */
    extractBasicInfo = (): void => {
        const channelNameLevel4 = this.getChannelNamesLevel4()[0];
        if (channelNameLevel4 === undefined) {
            return;
        }
        try {
            const channels = g_widgets1.getChannelsManager();
            const channel = channels.findChannel(channelNameLevel4);
            if (!channel) return;
            const value = channel.getValue();
            const type = channels.getValueType(channelNameLevel4);
            // a .SEVR name shares the channel of the PV, whose unit, limits and size do not belong to the severity
            const isSeverity = channels.isSeverityView(channelNameLevel4, channel);
            const ofValue = (text: unknown) => isSeverity ? "" : `${text}`;

            // also for a formula: all that is shown here belongs to its first PV
            this.getBasicInfoData()["Value"] = `${channels.getWidgetValue(channelNameLevel4) ?? textWithoutValue(channelNameLevel4)}`;
            this.getBasicInfoData()["Value count"] = isSeverity ? "1" : `${channels.getValueCount(channelNameLevel4) ?? (Array.isArray(value) ? value.length : 1)}`;
            this.getBasicInfoData()["Severity"] = `${channel.getSeverityStr()}`;
            this.getBasicInfoData()["Alarm status"] = `${channel.getStatusStr()}`;
            this.getBasicInfoData()["Access right"] = isSeverity
                ? Channel_ACCESS_RIGHTS[channels.getAccessRight(channelNameLevel4) ?? Channel_ACCESS_RIGHTS.NOT_AVAILABLE]
                : `${channel.getAccessRightStr()}`;
            this.getBasicInfoData()["Unit"] = ofValue(channel.getUnit());
            this.getBasicInfoData()["DBR type"] = ofValue(type === undefined ? "" : Channel_DBR_TYPE[type]);
            this.getBasicInfoData()["Precision"] = ofValue(channel.getPrecision() ?? 0);
            this.getBasicInfoData()["Alarm upper limit"] = ofValue(channel.getUpperAlarmLimit() ?? 0);
            this.getBasicInfoData()["Alarm lower limit"] = ofValue(channel.getLowerAlarmLimit() ?? 0);
            this.getBasicInfoData()["Display lower limit"] = ofValue(channel.getLowerDisplayLimit() ?? 0);
            this.getBasicInfoData()["Display upper limit"] = ofValue(channel.getUpperDisplayLimit() ?? 0);
            this.getBasicInfoData()["Control upper limit"] = ofValue(channel.getUpperCtrlLimit() ?? 0);
            this.getBasicInfoData()["Control lower limit"] = ofValue(channel.getLowerCtrlLimit() ?? 0);
            this.getBasicInfoData()["Time"] = `${channel.getTimeStamp()}`;
            this.getBasicInfoData()["Server address"] = `${channel.getServerAddr()}`;
        } catch (e) {
            Log.error(e);
        }
    };

    getBasicInfoData = () => {
        return this._basicInfoData;
    }

    // ------------------------ record and its fields ------------------------

    /** Ask the record to process. The user is told if this is not possible. */
    private processRecord = async () => {
        const channels = g_widgets1.getChannelsManager();
        // Use the same normalized name and protocol as the monitor, including for pasted names.
        const channel = channels.findChannel(this.getChannelNames()[0]);
        if (!channel) return;
        const { protocol } = channel;
        let recordName = channel.getChannelName();
        // A slash starts a PVA field path. Dots in internal PV names belong to the name.
        if (protocol === ChannelProtocol.PVA) recordName = recordName.split("/")[0];
        if (protocol === ChannelProtocol.CA || protocol === ChannelProtocol.PVA) recordName = recordName.split(".")[0];
        if (!recordName) return;
        const channelName = `${channelPrefixes[protocol]}${recordName}.PROC`;
        await this.reportWrite(channelName, channels.writeOnce(channelName, 1, this.getWidgetKey()));
    }

    /** Open another Probe for the PV of a link field. Constants and hardware addresses have none. */
    private probeLink = (link: string, isFullText: boolean) => {
        if (!isPvLink(link)) {
            return;
        }
        const target = link.trimStart();
        const name = target.split(/\s+/)[0];
        // A separator proves the PV name is complete even when CA cut off the link options.
        if (!isFullText && name === target && new TextEncoder().encode(link).length >= CA_STRING_BYTES) {
            g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox({
                info: {
                    messageType: "error",
                    humanReadableMessages: [`Cannot open ${name}. Channel Access may have truncated the PV name at ${CA_STRING_BYTES} bytes.`],
                    rawMessages: [],
                },
            });
            return;
        }
        // the fields come over CA, and so do the links of the record, whatever the default protocol is
        const isCa = name.includes("://") || g_widgets1.getChannelsManager().getProtocol(name) === ChannelProtocol.CA;
        g_widgets1.getUtilityWindows().openProbeWindow([], isCa ? name : channelPrefixes[ChannelProtocol.CA] + name);
    }

    getDbd = () => {
        return this._dbd;
    };

    /** The record type, undefined if it is not known or the PV is not a record. */
    getRtyp = (): string | undefined => {
        return this.getBasicInfoData()["Type"] || undefined;
    }

    /**
     * The name of the record, without protocol and field: "abc" for "ca://abc.VAL".
     *
     * @returns `undefined` if there is no channel, or it is not a CA channel
     */
    private getRecordName = (): string | undefined => {
        const channelName = this.getChannelNamesLevel4()[0];
        if (!channelName || g_widgets1.getChannelsManager().getProtocol(channelName) !== ChannelProtocol.CA) {
            return undefined;
        }
        return channelName.trim().replace(channelPrefixes[ChannelProtocol.CA], "").split(".")[0];
    }

    private getFieldValue = (field: type_recordField) => {
        const value = g_widgets1.getChannelsManager().getWidgetValue(field.channelName);
        if (field.isFullText && Array.isArray(value)) {
            return decodeText(value as number[]);
        }
        return getMenuText(field.menu, value);
    }

    /**
     * The choices of a menu field, as the IOC reports them: it can have its own ones, for example for SCAN. It sends only
     * the first 16, the others come from the definition of the record type.
     */
    private getMenuChoices = (field: type_recordField): string[] => {
        if (field.menu.length === 0) {
            return field.menu;
        }
        const channels = g_widgets1.getChannelsManager();
        const choices = channels.getEnumChoices(field.channelName)?.slice(0, channels.getNumerOfStringsUsed(field.channelName)) ?? [];
        return choices.length === 0 ? field.menu : choices.length < 16 ? choices : [...choices, ...field.menu.slice(16)];
    }

    private isDefaultValue = (field: type_recordField, value: string | number | string[] | number[]): boolean => {
        if (typeof field.defaultValue === "number" && typeof value === "string") {
            // an enum field, such as VAL of a bo record, has the text of its present state
            return g_widgets1.getChannelsManager().getWidgetValue(field.channelName, true) === field.defaultValue;
        }
        return value === field.defaultValue;
    }

    /** The IOC decides for each field if it can be written. */
    private getFieldAccessRight = (field: type_recordField): Channel_ACCESS_RIGHTS => {
        // the severity is read together with the PV itself, whose access right does not count here
        if (field.name === "SEVR") {
            return Channel_ACCESS_RIGHTS.READ_ONLY;
        }
        return g_widgets1.getChannelsManager().getAccessRight(field.channelName) ?? Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
    }

    /**
     * Open the record definition in a new text editor window, or show an error
     * message if the PV has no record type.
     */
    private showRecordDefinition = (shortVersion: boolean) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const record = this.generateRecord(shortVersion);
        if (record === undefined) {
            displayWindowClient.getIpcManager().handleDialogShowMessageBox({
                info: {
                    messageType: "error",
                    humanReadableMessages: [`Failed to generate record for channel ${this.getChannelNames()[0]}`],
                    rawMessages: ["Did not find the record type"],
                }
            })
            return;
        }
        g_widgets1.getUtilityWindows().openTextEditorWindow({
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            fileName: "",
            manualOpen: false,
            openNewWindow: true,
            fileContent: record,
        })
    }

    /**
     * Generate an EPICS record database definition for the current channel
     * using live field values from the running IOC, see {@link createRecordDefinition}.
     *
     * @param shortVersion - When `true`, only fields whose values differ from
     *   their defaults are included. When `false` (default), all fields are
     *   listed with unchanged ones commented out.
     * @returns The record definition, or `undefined` if the channel has no record type.
     */
    generateRecord = (shortVersion: boolean = false): string | undefined => {
        const rtyp = this.getRtyp();
        const recordName = this.getRecordName();
        if (!rtyp || !recordName || (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i).test(rtyp)) {
            return undefined;
        }
        // the profile has no definition of this record type
        if (this._recordFields.length === 0) {
            return undefined;
        }
        const fields: type_recordFieldValue[] = [];
        const missingFields: string[] = [];
        for (const field of this._recordFields) {
            const value = this.getFieldValue(field);
            if (field.name === "NAME") {
                continue;
            }
            if (value === undefined) {
                missingFields.push(field.name);
            } else {
                fields.push({ name: field.name, value, defaultValue: field.defaultValue, isDefault: this.isDefaultValue(field, value) });
            }
        }
        return createRecordDefinition(rtyp, recordName, fields, shortVersion, missingFields);
    }

    // --------------------------------- tdl ---------------------------------

    static generateDefaultTdl = () => {
        const defaultTdl: type_Probe_tdl = structuredClone(defaultProbeTdl);
        defaultTdl["widgetKey"] = GlobalMethods.generateWidgetKey(defaultTdl["type"]);
        return defaultTdl;
    };

    generateDefaultTdl: () => type_Probe_tdl = Probe.generateDefaultTdl;

    // static method for generating TDL for utility window
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_Probe_tdl => {
        const result = this.generateDefaultTdl();
        result.channelNames = utilityOptions.channelNames as string[];
        return result;
    };

    // ------------------------------- sidebar -------------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ProbeSidebar(this);
        }
    }

    // ------------------------------ life cycle ------------------------------

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const dbdAssigned = Object.keys(this.getDbd().getRecords()).length > 0;

        if (dbdAssigned) {
            this.probePresentChannel();
        } else {
            const ipcManager = displayWindowClient.getIpcManager();
            ipcManager.sendFromRendererProcess("request-epics-dbd", {
                displayWindowId: displayWindowClient.getWindowId(),
                widgetKey: this.getWidgetKey(),
            })
        }
    }
}
