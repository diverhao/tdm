import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import * as React from "react";
import { isEnterKey } from "../../helperWidgets/SharedElements/isEnterKey";
import { g_widgets1, getMouseEventClientX, getMouseEventClientY } from "../../global/GlobalVariables";
import { copyText } from "../../global/copyText";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { PvTableSidebar } from "./PvTableSidebar";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { rendererWindowState } from "../../windows/DisplayWindow/WindowState";
import { Channel_ACCESS_RIGHTS, channelPrefixes, ChannelProtocol, ChannelSeverity, stringifyChannelData, stripIaDeclaration } from "../../../common/Epics";
import { PvTableRows, type type_PvTableNames, type type_PvTableRow } from "./PvTableRows";
import { PvTableSettings } from "./PvTableSettings";
import { describeTarget, editDraft, otherPvProblem, startDraft, type type_valueDraft, useDraft } from "../valueDraft";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { useChannelNameHint } from "../../helperWidgets/ChannelNameHint/useChannelNameHint";
import { Table } from "../../helperWidgets/Table/Table";
import { calcVisibleLines } from "../../helperWidgets/Table/visibleLines";
import { AlarmOutlineStyle } from "../BaseWidget/BaseWidget";
import { ElementDropDownMenu } from "../../helperWidgets/SharedElements/DropDownMenu";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { defaultPvTableTdl, type_PvTable_tdl } from "../../../common/types/type_widget_tdl";
import { Log } from "../../../common/Log";
import { Macros } from "../../../common/Macros";

const readOnlyProblem = "the PV is read-only";

/** The table has these columns before the first field column: selected, name, set value, snapshot value. */
const NUM_FIXED_COLUMNS = 4;

/** These columns show data of the PV itself, so they do not need a channel for "<PV>.<field>". */
const FIELDS_WITHOUT_CHANNEL = ["units", "value", "time", "severity"];

/** New numeric snapshots also remember the description used by the table's value editor. */
type PvTableTdl = type_PvTable_tdl & { channelValueTargets?: string[] };

export class PvTable extends BaseWidget {

    _fieldNames: string[] = [];

    _ElementTableCell: ({ children, columnIndex, additionalStyle }: { children?: React.ReactNode; columnIndex: number; additionalStyle?: React.CSSProperties }) => React.JSX.Element;
    _ElementTableLine: ({ children, additionalStyle, lineIndex, selectable }: { children?: React.ReactNode; additionalStyle?: React.CSSProperties; lineIndex?: number; selectable?: boolean }) => React.JSX.Element;
    _ElementTableHeaderResizer: ({ columnIndex }: { columnIndex: number }) => React.JSX.Element;
    _ElementTableLineMemo: React.MemoExoticComponent<(input: any) => React.JSX.Element>;

    /**
     * The PVs of the table with their saved values and check marks.
     *
     * The row names are the level-5 channel names. The _channelNamesLevel0 are derived from them and
     * the field names. The TDL stores the row names.
     */
    private readonly _rows: PvTableRows;

    private readonly _settings: PvTableSettings;
    showSettings: boolean = false;

    private readonly _table: Table;

    /** the header cell and the row whose name is being typed, -1 if there is none */
    private _editedFieldIndex = -1;
    private _editedRowIndex = -1;

    private _filterWords: string[] = [];

    private readonly _scrollAreaRef = React.createRef<HTMLDivElement>();
    /** an empty element in front of the first PV line */
    private readonly _linesTopRef = React.createRef<HTMLDivElement>();

    constructor(widgetTdl: PvTableTdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this.setMacros(new Macros(widgetTdl.macros));
        this.setFieldNames([...widgetTdl.fieldNames]);
        this._rows = new PvTableRows(widgetTdl.channelNames, widgetTdl.channelValues, widgetTdl.channelSelects,
            widgetTdl.channelValueNames, widgetTdl.channelValueTargets);
        this._settings = new PvTableSettings(this);

        this._table = new Table(this.initColumnWidths(), this);
        this._ElementTableCell = this.getTable().getElementTableCell();
        this._ElementTableLine = this.getTable().getElementTableLine();
        this._ElementTableHeaderResizer = this.getTable().getElementTableHeaderResizer();
        this._ElementTableLineMemo = this.getTable().getElementTableLineMemo();
    }

    private initColumnWidths = (): number[] => {
        return new Array(NUM_FIXED_COLUMNS + this.getFieldlNames().length).fill(defaultFontSize * 10);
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
        // The first render does not know which lines are visible. Fill them before the table is painted.
        React.useLayoutEffect(this.updateVisibleLines, [g_widgets1.isEditing(), this.showSettings]);

        React.useEffect(() => {
            const observer = new ResizeObserver(this.updateVisibleLines);
            if (this._scrollAreaRef.current !== null) {
                observer.observe(this._scrollAreaRef.current);
            }
            return () => observer.disconnect();
        }, []);

        return (
            <div
                ref={this._scrollAreaRef}
                style={{ ...this.getElementBodyRawStyle(), overflow: "scroll", }}
                onScroll={this.updateVisibleLines}
                onMouseDown={(event) => { if (this.isBesideArea(event)) this._handleMouseDown(event); }}
                onDoubleClick={(event) => { if (this.isBesideArea(event)) this._handleMouseDoubleClick(event); }}
            >
                <this._ElementArea></this._ElementArea>
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    /**
     * In the editor the content takes no clicks, and the area around it is only as large as the widget. It moves away when
     * the table is scrolled.
     */
    private isBesideArea = (event: React.MouseEvent<HTMLElement>): boolean => {
        const { currentTarget, target, nativeEvent } = event;
        // not on a scroll bar
        return g_widgets1.isEditing() && target === currentTarget
            && nativeEvent.offsetX < currentTarget.clientWidth && nativeEvent.offsetY < currentTarget.clientHeight;
    }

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
                    userSelect: "none",
                    flexDirection: "column",
                    fontSize: `${this.getStyle().fontSize}px`,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                {/* The editor can scroll and select the widget. Even scrolled controls must ignore mouse and keyboard. */}
                <div inert={g_widgets1.isEditing()} style={{ display: "contents" }}>
                    {this.showSettings ? this.getSettings().getElement() : <this._ElementPvTable />}
                </div>
            </div>
        );
    };

    /** Render the table again, without the other parts of the widget. Set while the table is shown. */
    forceUpdateTable: () => void = () => { };

    /**
     * Find the lines that can be seen. Only their content is rendered, the other lines are empty or keep
     * their old content.
     */
    private updateVisibleLines = () => {
        const scrollArea = this._scrollAreaRef.current;
        const linesTop = this._linesTopRef.current;
        const container = linesTop?.offsetParent;
        if (scrollArea === null || !linesTop || !(container instanceof HTMLElement)) {
            return;
        }
        const table = this.getTable();
        const visibleLines = calcVisibleLines(
            scrollArea.scrollTop,
            scrollArea.clientHeight,
            container.offsetTop + linesTop.offsetTop,
            table.lineHeight,
            Infinity
        );
        // one more line on each side, because the buttons above the lines can change their height a little
        const start = Math.max(0, visibleLines.start - 1);
        const numLines = visibleLines.end + 1 - start;
        if (table.toBeUpdatedLineIndices[0] === start && table.toBeUpdatedLineIndices.length === numLines) {
            return;
        }
        table.toBeUpdatedLineIndices = Array.from({ length: numLines }, (_, index) => start + index);
        this.forceUpdateTable();
    }

    _ElementTableHeaderOptionsMenu = ({ fieldIndex }: { fieldIndex: number }) => {
        return (
            <this._ElementOptionsMenu
                callbacks={{
                    // a new field has no name yet, so there is nothing to connect
                    "Add new field to left": () => {
                        this.getFieldlNames().splice(fieldIndex, 0, "");
                        this.forceUpdateTable();
                    },
                    "Add new field to right": () => {
                        this.getFieldlNames().splice(fieldIndex + 1, 0, "");
                        this.forceUpdateTable();
                    },
                    "Remove field": () => {
                        this.getFieldlNames().splice(fieldIndex, 1);
                        this.updateChannels();
                        this.forceUpdateTable();
                    },
                    "Move to left": () => {
                        this.swapFields(fieldIndex, fieldIndex - 1);
                    },
                    "Move to right": () => {
                        this.swapFields(fieldIndex, fieldIndex + 1);
                    },
                    "Rename field": () => {
                        this._editedFieldIndex = fieldIndex;
                        this.forceUpdateTable();
                    },
                }}
            ></this._ElementOptionsMenu>
        )
    }

    _ElementTableLineOptionsMenu = ({ rowIndex }: { rowIndex: number }) => {
        return (
            <this._ElementOptionsMenu
                callbacks={{
                    "Add new channel above": () => {
                        this.insertAndEditRow(rowIndex);
                    },
                    "Add new channel below": () => {
                        this.insertAndEditRow(rowIndex + 1);
                    },
                    "Remove channel": () => {
                        this.getRows().remove(rowIndex);
                        this.updateChannels();
                        this.forceUpdateTable();
                    },
                    "Move up": () => {
                        this.getRows().swap(rowIndex, rowIndex - 1);
                        this.forceUpdateTable();
                    },
                    "Move down": () => {
                        this.getRows().swap(rowIndex, rowIndex + 1);
                        this.forceUpdateTable();
                    },
                    "Rename channel": () => {
                        this._editedRowIndex = rowIndex;
                        this.forceUpdateTable();
                    },
                    "Probe": () => {
                        g_widgets1.getUtilityWindows().openProbeWindow([], this.getRowChannelName(rowIndex));
                    },
                    "Channel Graph": () => {
                        g_widgets1.getUtilityWindows().openChannelGraphWindow([], this.getRowChannelName(rowIndex));
                    },
                    "Copy data": () => {
                        const channelName = this.getRowChannelName(rowIndex);
                        const data = g_widgets1.getChannelsManager().getSnapshot(channelName);
                        if (data) {
                            void copyText(stringifyChannelData({ ...data, channelName: channelName }, { space: 4, nonFinite: "null" }));
                        }
                    }
                }}
            ></this._ElementOptionsMenu>
        )
    }

    private _ElementOptionsMenu = ({ callbacks }: { callbacks: Record<string, () => void> }) => {
        return (
            <div style={{
                backgroundColor: "rgba(0,0,0,0)",
                display: "inline-flex",
                flexDirection: "column",
                borderRadius: 5,
                fontFamily: defaultFontFamily,
                fontSize: defaultFontSize,
                fontStyle: defaultFontStyle,
                fontWeight: defaultFontWeight,
                overflow: "hidden",
            }}
            >
                <ElementDropDownMenu callbacks={callbacks}></ElementDropDownMenu>
            </div>
        )
    }

    private readonly _nameInputStyle: React.CSSProperties = {
        padding: 0,
        boxSizing: "border-box",
        outline: "none",
        width: "100%",
        border: "solid 1px rgba(255,0,0,1)",
        borderRadius: 0,
        fontSize: defaultFontSize,
        fontFamily: defaultFontFamily,
        fontStyle: defaultFontStyle,
        fontWeight: defaultFontWeight,
    };

    private readonly _nameTextStyle: React.CSSProperties = {
        width: "100%",
        height: "100%",
        border: "solid 1px rgba(255,0,0,0)",
        display: "inline-flex",
        alignItems: 'center',
        justifyContent: "flex-start",
    };

    _ElementTableLineChannelName = ({ rowIndex }: { rowIndex: number }) => {
        const [channelName, setChannelName] = React.useState<string>(this.getRows().getName(rowIndex));
        const formElementRef = React.useRef<HTMLFormElement>(null);

        const channelNameHint = useChannelNameHint(() => {
            // the list is positioned in the area that scrolls with the lines
            const container = formElementRef.current?.offsetParent;
            if (!formElementRef.current || !container) {
                return undefined;
            }
            const rectForm = formElementRef.current.getBoundingClientRect();
            const rectContainer = container.getBoundingClientRect();
            return {
                left: rectForm.left - rectContainer.left,
                top: rectForm.bottom - rectContainer.top + 5,
                width: rectForm.width - 5,
                maxHeight: 200,
            };
        }, (selectedName: string) => {
            channelNameHint.hide();
            setChannelName(selectedName);
            this.renameRow(rowIndex, selectedName);
        });

        const showPeekDiv = (event: React.MouseEvent) => {
            if (event.button === 1) {
                event.preventDefault();
                // this <div /> element is removed in DisplayWindowClient mouseup event
                g_widgets1.getRoot().getPeekComponents().createChannelNamePeekDiv(getMouseEventClientX(event), getMouseEventClientY(event), channelName);
            }
        };

        if (this._editedRowIndex !== rowIndex) {
            return (
                <div
                    style={{ ...this._nameTextStyle, overflow: "hidden" }}
                    onDoubleClick={() => {
                        this._editedRowIndex = rowIndex;
                        this.forceUpdateTable();
                    }}
                    onMouseDown={showPeekDiv}
                >
                    {channelName}
                </div>
            )
        }

        return (
            <div
                style={{
                    width: "100%",
                    overflow: "visible",
                }}
                onMouseDown={showPeekDiv}
            >
                <form
                    ref={formElementRef}
                    onSubmit={(event) => {
                        event.preventDefault();
                        channelNameHint.hide();
                        this.renameRow(rowIndex, channelName);
                    }}
                    style={{
                        width: "100%",
                    }}
                >
                    <input
                        value={channelName}
                        autoFocus={true}
                        spellCheck={false}
                        style={{ ...this._nameInputStyle, userSelect: "auto" }}
                        onChange={(event) => {
                            setChannelName(event.target.value);
                            channelNameHint.search(event.target.value);
                        }}
                        onBlur={() => {
                            channelNameHint.hide();
                            setChannelName(this.getRows().getName(rowIndex));
                            this._editedRowIndex = -1;
                            this.forceUpdateTable();
                        }}
                    >
                    </input>

                    {channelNameHint.element}
                </form>
            </div>
        )
    }

    _ElementTableHeaderFieldName = ({ fieldIndex }: { fieldIndex: number }) => {
        const [fieldName, setFieldName] = React.useState<string>(this.getFieldlNames()[fieldIndex]);

        if (this._editedFieldIndex !== fieldIndex) {
            return (
                <div
                    style={this._nameTextStyle}
                    onDoubleClick={() => {
                        this._editedFieldIndex = fieldIndex;
                        this.forceUpdateTable();
                    }}
                >
                    {fieldName}
                </div>
            )
        }

        return (
            <div>
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        this._editedFieldIndex = -1;
                        this.getFieldlNames()[fieldIndex] = fieldName;
                        this.updateChannels();
                        this.forceUpdateTable();
                    }}
                    style={{
                        width: "100%",
                    }}
                >
                    <input
                        value={fieldName}
                        autoFocus={true}
                        spellCheck={false}
                        style={this._nameInputStyle}
                        onChange={(event) => {
                            setFieldName(event.target.value);
                        }}
                        onBlur={() => {
                            setFieldName(this.getFieldlNames()[fieldIndex]);
                            this._editedFieldIndex = -1;
                            this.forceUpdateTable();
                        }}
                    >
                    </input>
                </form>
            </div>
        )
    }

    _ElementHeader = () => {
        const [filterText, setFilterText] = React.useState(this._filterWords.join(" "));
        return (
            <div style={{
                width: "100%",
                display: "inline-flex",
                flexDirection: "row",
                justifyContent: "flex-start",
                alignItems: "center",
                paddingLeft: 10,
                marginBottom: 10,
            }}>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    marginRight: 10,
                }}>
                    Filter:
                </div>
                <form onSubmit={(event) => {
                    event.preventDefault();
                }}>
                    <input
                        value={filterText}
                        spellCheck={false}
                        onChange={(event) => {
                            const newText = event.target.value;
                            setFilterText(newText);
                            this._filterWords = newText.split(/\s+/).filter(word => word !== "");
                            this.forceUpdateTable();
                        }}
                    >
                    </input >
                </form>
                <ElementRectangleButton
                    marginLeft={10}
                    handleClick={() => {
                        this.insertAndEditRow(0);
                    }}
                >
                    Add channel
                </ElementRectangleButton>
                <ElementRectangleButton
                    marginLeft={10}
                    handleClick={() => {
                        this.setShowSettings(true);
                    }}
                >
                    Settings
                </ElementRectangleButton>
                <ElementRectangleButton
                    marginLeft={10}
                    handleClick={this.copyAllData}
                >
                    Copy all data
                </ElementRectangleButton>
                <ElementRectangleButton
                    marginLeft={10}
                    handleClick={this.takeSnapshot}
                >
                    Take value snapshot
                </ElementRectangleButton>
                <ElementRectangleButton
                    marginLeft={10}
                    handleClick={this.restoreSnapshot}
                >
                    Restore value snapshot
                </ElementRectangleButton>
            </div>
        )
    }

    _ElementPvTable = () => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdateTable = () => {
            forceUpdate({});
        }
        this.getTable().updateForceUpdateTableFunc(this.forceUpdateTable);

        const macros = this.getAllMacros();
        const fields = this.expandFields(macros);
        const { expandName } = this.createNameExpander(macros);
        const rows = this.getRows().getAll();
        const visibleLines = new Set(this.getTable().toBeUpdatedLineIndices);

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    fontFamily: defaultFontFamily,
                    fontSize: defaultFontSize,
                    fontWeight: defaultFontWeight,
                    fontStyle: defaultFontStyle,
                    display: 'inline-flex',
                    flexDirection: "column",
                    flexWrap: "nowrap",
                    justifyContent: "flex-start",
                    alignItems: 'center',
                }}>
                <this._ElementHeader></this._ElementHeader>
                {/* header line */}
                <this._ElementTableLine selectable={false}>
                    <div style={{
                        width: 3,
                        height: "100%",
                        boxSizing: "border-box",
                    }}>
                    </div>

                    {["Selected", "Name", "set value", "Snapshot value"].map((title: string, columnIndex: number) => {
                        return (
                            <this._ElementTableCell key={title} columnIndex={columnIndex} additionalStyle={{ justifyContent: "space-between" }}>
                                {title}
                                <this._ElementTableHeaderResizer columnIndex={columnIndex}></this._ElementTableHeaderResizer>
                            </this._ElementTableCell>
                        );
                    })}
                    {/* PV fields  */}
                    {this.getFieldlNames().map((fieldName: string, index: number) => {
                        return (
                            <this._ElementTableCell
                                key={`${fieldName}-${index}`}
                                columnIndex={index + NUM_FIXED_COLUMNS}
                                additionalStyle={{ justifyContent: "space-between" }}
                            >
                                {/* field name, with Input */}
                                <this._ElementTableHeaderFieldName fieldIndex={index}></this._ElementTableHeaderFieldName>
                                {/* options */}
                                <this._ElementTableHeaderOptionsMenu fieldIndex={index}></this._ElementTableHeaderOptionsMenu>
                                {/* resizer */}
                                <this._ElementTableHeaderResizer columnIndex={index + NUM_FIXED_COLUMNS}></this._ElementTableHeaderResizer>

                            </this._ElementTableCell>
                        );
                    })}
                </this._ElementTableLine>
                <div ref={this._linesTopRef}></div>
                {/* content lines */}
                {
                    this.getRows().filter(this._filterWords, this._editedRowIndex).map((rowIndex: number, lineIndex: number) => {
                        const row = rows[rowIndex];
                        return (
                            <this._ElementTableLineMemo
                                key={`${row.name}-${rowIndex}`}
                                lineIndex={lineIndex}
                                selectable={false}
                            >
                                {/* lazy rendering */}
                                {visibleLines.has(lineIndex) ? this.createLineContent(row, rowIndex, expandName(row.name), fields) : null}
                            </this._ElementTableLineMemo>
                        );
                    })
                }
            </div >
        )

    };

    /** The cells of one PV. */
    private createLineContent = (row: type_PvTableRow, rowIndex: number, channelNameLevel4: string, fields: string[]) => {
        const severity = g_widgets1.getChannelsManager().getWidgetSeverity(channelNameLevel4);
        return (
            <>
                <div style={{
                    width: 3,
                    height: "100%",
                    boxSizing: "border-box",
                    borderLeft: AlarmOutlineStyle[severity]
                }}>

                </div>
                {/* Channel selected */}
                <this._ElementTableCell columnIndex={0} additionalStyle={{ justifyContent: "space-between" }}>
                    <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={() => {
                            if (g_widgets1.isEditing()) return;
                            this.getRows().toggleSelected(rowIndex);
                            this.forceUpdateTable();
                        }}
                    />
                </this._ElementTableCell>
                {/* PV name */}
                <this._ElementTableCell columnIndex={1} additionalStyle={{ justifyContent: "space-between" }}>
                    <this._ElementTableLineChannelName rowIndex={rowIndex}></this._ElementTableLineChannelName>
                    <this._ElementTableLineOptionsMenu rowIndex={rowIndex}></this._ElementTableLineOptionsMenu>
                </this._ElementTableCell>
                {/* PV value set */}
                <this._ElementTableCell columnIndex={2}>
                    <this._ElementChannelValueInputDiv channelNameLevel4={channelNameLevel4}></this._ElementChannelValueInputDiv>
                </this._ElementTableCell>
                {/* snapshot values */}
                <this._ElementTableCell columnIndex={3}>
                    {row.value}
                </this._ElementTableCell>
                {/* PV fields  */}
                {fields.map((fieldName: string, index: number) => {
                    return (
                        <this._ElementTableCell
                            key={`${fieldName}-${index}`}
                            columnIndex={index + NUM_FIXED_COLUMNS}
                        >
                            {this.getChannelValueText(channelNameLevel4, fieldName)}
                        </this._ElementTableCell>
                    );
                })}
            </>
        );
    }

    _ElementChannelValueInputDiv = ({ channelNameLevel4 }: { channelNameLevel4: string }) => {
        const currentText = this.getChannelValueText(channelNameLevel4, "value");
        const channels = g_widgets1.getChannelsManager();
        const shownValue = channels.getWidgetValue(channelNameLevel4, true);
        const accessRight = channels.getAccessRight(channelNameLevel4) ?? Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        // a PV that is away has no text to keep, an empty one would clear it when it comes back
        const hasTextToKeep = accessRight >= Channel_ACCESS_RIGHTS.WRITE_ONLY && shownValue !== undefined;
        const elementRef = React.useRef<HTMLInputElement>(null);
        const [draft, setDraft] = useDraft<type_valueDraft>(elementRef, hasTextToKeep);
        const createDraft = () => startDraft(this, currentText, shownValue, channelNameLevel4);
        if (channelNameLevel4 === "") {
            return null;
        }

        const setBorderColor = (color: string) => {
            if (elementRef.current !== null) {
                elementRef.current.style["border"] = `solid 1px ${color}`;
            }
        };

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                }}
            >
                <input
                    style={{
                        backgroundColor: "rgba(0,0,0,0)",
                        padding: 0,
                        border: "solid 1px rgba(0,0,0,0)",
                        outline: "none",
                        boxSizing: "border-box",
                        width: "100%",
                        height: "100%",
                        fontFamily: defaultFontFamily,
                        fontSize: defaultFontSize,
                    }}
                    onMouseOver={() => {
                        setBorderColor("rgba(0,0,0,1)");
                    }}
                    onMouseLeave={() => {
                        if (document.activeElement !== elementRef.current) {
                            setBorderColor("rgba(0,0,0,0)");
                        }
                    }}
                    ref={elementRef}
                    type="text"
                    value={draft?.text ?? currentText}
                    onChange={(event) => {
                        setDraft(editDraft(this, draft ?? createDraft(), event.target.value, channelNameLevel4));
                    }}
                    onKeyDown={(event) => {
                        if (isEnterKey(event)) {
                            if (draft !== undefined) {
                                this.putDraft(channelNameLevel4, draft);
                            }
                            elementRef.current?.blur();
                        }
                    }}
                    onFocus={() => {
                        if (hasTextToKeep) {
                            setDraft(createDraft());
                        }
                        setBorderColor("rgba(0,0,0,1)");
                    }}
                    onBlur={() => {
                        // text that was not sent is dropped
                        setDraft(undefined);
                        setBorderColor("rgba(0,0,0,0)");
                    }}
                    // the click alone does not give it the focus
                    onClick={() => {
                        elementRef.current?.focus();
                    }}
                ></input>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // -------------------- rows and fields ----------------

    private insertAndEditRow = (rowIndex: number) => {
        this.getRows().insert(rowIndex);
        this._editedRowIndex = rowIndex;
        this.forceUpdateTable();
    }

    private renameRow = (rowIndex: number, channelName: string) => {
        this._editedRowIndex = -1;
        this.getRows().rename(rowIndex, channelName);
        this.updateChannels();
        this.forceUpdateTable();
    }

    private swapFields = (index1: number, index2: number) => {
        const fieldNames = this.getFieldlNames();
        if (index1 in fieldNames && index2 in fieldNames) {
            [fieldNames[index1], fieldNames[index2]] = [fieldNames[index2], fieldNames[index1]];
            this.forceUpdateTable();
        }
    }

    /**
     * Replace the PVs of the table. A PV that stays keeps its saved value and check mark.
     */
    setChannelNames = (newNames: string[]) => {
        this.getRows().replaceNames(newNames);
        this.updateChannels();
    }

    setShowSettings = (showSettings: boolean) => {
        this.showSettings = showSettings;
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        g_flushWidgets();
    }

    // -------------------- value snapshot ----------------

    private takeSnapshot = () => {
        if (g_widgets1.isEditing()) return;
        this.getRows().takeSnapshot(this.createNameExpander(), channelName => {
            return g_widgets1.getChannelsManager().getWidgetValue(channelName, true);
        }, describeTarget);
        this.forceUpdateTable();
    }

    /** The PVA requests for POWER and POWER/value may both write the same value field of POWER, as POWER.VAL does. */
    private restoreKey = (name: string): string => {
        const channel = g_widgets1.getChannelsManager().findChannel(name);
        if (channel?.protocol === ChannelProtocol.CA) return name.replace(/\.VAL$/, "");
        if (channel?.protocol !== ChannelProtocol.PVA) return name;
        const pv = channel.getChannelName().split("/")[0].replace(/\.VAL$/, "");
        const field = [channel.getPvRequest(), channel.getValuePvRequest()].filter(Boolean).join(".");
        return `pva://${pv}/${field}`;
    }

    /** Write the saved values of the checked lines. One message tells which of them could not be written. */
    private restoreSnapshot = async () => {
        if (g_widgets1.isEditing()) return;
        const snapshot = this.getRows().getSnapshot(this.createNameExpander(), this.restoreKey);
        // a value whose line shows another PV now is gone
        this.forceUpdateTable();

        const failed = (await Promise.all(snapshot.map(async ({ channelName, value, valueTarget }) => {
            const problem = this.findRestoreProblem(channelName, value, valueTarget) ?? await g_widgets1.getChannelsManager().write(channelName, value);
            return problem === undefined ? [] : [{ channelName, problem }];
        }))).flat();
        // the display can be replaced or edited in the meantime
        if (failed.length === 0 || g_widgets1.isEditing() || g_widgets1.getBaseWidget(this.getWidgetKey()) !== this) {
            return;
        }
        const problems = failed.map(({ channelName, problem }) => `${channelName}: ${problem}`);
        // New lines are checked, also those that only show a read-only PV. They need a message only if nothing was written.
        if (failed.length < snapshot.length && failed.every(({ problem }) => problem === readOnlyProblem)) {
            Log.warn("Not restored:", problems.join(", "));
            return;
        }
        g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox({
            info: {
                messageType: "error",
                humanReadableMessages: [`Failed to restore ${problems.length} of ${snapshot.length} values.`],
                rawMessages: problems,
            },
        });
    }

    /** Why a saved number must not be written to a PV: its server came back with another kind of value, or it is read-only. */
    private findRestoreProblem = (channelName: string, value: number, valueTarget?: string): string | undefined => {
        const channels = g_widgets1.getChannelsManager();
        const accessRight = channels.getAccessRight(channelName);
        if (accessRight === Channel_ACCESS_RIGHTS.READ_ONLY || accessRight === Channel_ACCESS_RIGHTS.NO_ACCESS) {
            return readOnlyProblem;
        }
        if (typeof channels.getWidgetValue(channelName, true) === "string") {
            return "its value is a text now";
        }
        const arrayProblem = channels.findArrayProblem(channelName, value);
        if (arrayProblem !== undefined) return arrayProblem;
        // A legacy file has no type information. A disconnected PV gets the regular connection error from write().
        if (valueTarget !== undefined && channels.findChannel(channelName)?.isConnected() && (!valueTarget || valueTarget !== describeTarget(channelName))) {
            return otherPvProblem;
        }
        return undefined;
    }

    /** Fills the present macros into the names of the lines. */
    private createNameExpander = (macros = this.getAllMacros()): type_PvTableNames => {
        const channels = g_widgets1.getChannelsManager();
        return {
            expandName: name => BaseWidget.channelNameLevel0to4(name.trim(), macros).trim(),
            addProtocol: channelName => {
                const name = channelName.trim();
                const prefix = channelPrefixes[channels.getProtocol(name)];
                return name.startsWith(prefix) ? name : prefix + name;
            },
        };
    }

    private copyAllData = () => {
        const { expandName } = this.createNameExpander();
        const result: Record<string, unknown> = {};
        for (const name of this.getChannelNamesLevel5()) {
            const channelName = expandName(name);
            result[channelName] = g_widgets1.getChannelsManager().getSnapshot(channelName);
        }
        void copyText(stringifyChannelData(result, { space: 4, nonFinite: "null" }));
    }

    // -------------------- channels ----------------

    /** The name of the PV in this row, with the macros replaced, as it is connected. */
    private getRowChannelName = (rowIndex: number): string => {
        return this.createNameExpander().expandName(this.getRows().getName(rowIndex));
    }

    /** Resolve the columns with the same table macros for subscriptions and cell values. */
    private expandFields = (macros: Macros) => this.getFieldlNames().map(name => macros.apply(name).trim());

    /** update channelNamesLevel0 from the row names and the field names */
    processChannelNames(): void {
        const channelNames = this.getChannelNamesLevel0();
        channelNames.length = 0;
        const macros = this.getAllMacros();
        const fieldNames = this.expandFields(macros).filter(name => name !== "" && !FIELDS_WITHOUT_CHANNEL.includes(name));
        for (const channelName of this.getChannelNamesLevel5()) {
            if (channelName.trim() === "") {
                continue;
            }
            // A dot in a macro key is not a field. Only the expanded PV can already have one.
            // Do not turn a variable declaration into separate local channels such as loc://x.RTYP.
            const expandedName = macros.apply(channelName.trim()).trim();
            if (expandedName !== "" && !expandedName.includes(".") && stripIaDeclaration(expandedName) === expandedName) {
                for (const fieldName of fieldNames) {
                    channelNames.push(`${expandedName}.${fieldName}`);
                }
            }
            channelNames.push(channelName);
        }
        super.processChannelNames(false);
        this.getRows().updateValueNames(this.createNameExpander(macros), g_widgets1.isEditing());
    }

    /**
     * Connect the channels of the present rows and fields, and release those that the table no longer uses.
     *
     * The table owns a channel once, also when several rows use it.
     */
    private updateChannels = () => {
        const channels = g_widgets1.getChannelsManager();
        const oldNames = this.getChannelNamesLevel3();
        this.processChannelNames();
        if (g_widgets1.isEditing()) {
            return;
        }
        const usedKeys = new Set(this.getChannelNamesLevel3().map(name => channels.keyFor(name)));
        for (const name of oldNames) {
            if (!usedKeys.has(channels.keyFor(name))) {
                channels.destroyChannel(name, this.getWidgetKey());
            }
        }
        channels.connectAllChannels([this.getWidgetKey()]);
    }

    getChannelValue = (baseChannelName: string, fieldName: string) => {
        if (g_widgets1.getRendererWindowStatus() !== rendererWindowState.operating) {
            // what this cell will show
            const hasValue = baseChannelName !== "" && fieldName.trim() !== ""
                && (FIELDS_WITHOUT_CHANNEL.includes(fieldName) || !baseChannelName.includes("."));
            return hasValue ? `${baseChannelName}.${fieldName}` : undefined;
        }
        const channels = g_widgets1.getChannelsManager();
        switch (fieldName) {
            case "value": return channels.getWidgetValue(baseChannelName);
            case "units": return channels.getUnit(baseChannelName);
            case "severity": return ChannelSeverity[channels.getWidgetSeverity(baseChannelName)];
            case "time": return channels.getTimeStamp(baseChannelName)?.toString();
            default:
                if (baseChannelName.includes(".")) return undefined;
                return channels.getWidgetValue(baseChannelName + "." + fieldName);
        }
    };

    /** Write what the operator has entered. The text at the beginning stands for the value of the PV, see submitDraft(). */
    private putDraft = (channelName: string, { text, shown, target }: type_valueDraft) => {
        // a text for a PV that was not there yet cannot be meant for another one
        if (target !== "" && target !== describeTarget(channelName)) {
            this.showWriteProblem(channelName, otherPvProblem);
            return;
        }
        this.putInput(channelName, (text === shown.text ? shown.value : undefined) ?? text);
    }

    /** The elements of an array are separated by commas. */
    private getChannelValueText = (baseChannelName: string, fieldName: string): string => {
        return `${this.getChannelValue(baseChannelName, fieldName) ?? ""}`;
    }

    // --------------------- getters and setters -------------------------

    getTable = () => {
        return this._table;
    }

    getSettings = () => {
        return this._settings;
    };

    getRows = () => {
        return this._rows;
    }

    /** The PV names of the rows as typed. Use setChannelNames() to change them. */
    getChannelNamesLevel5 = () => {
        return this.getRows().getNames();
    }

    getFieldlNames = () => {
        return this._fieldNames;
    };

    setFieldNames = (newNames: string[]) => {
        this._fieldNames = newNames;
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_PvTable_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultPvTableTdl.type);
        return structuredClone({
            ...defaultPvTableTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = PvTable.generateDefaultTdl;

    // static method for generating a widget tdl with external PV name
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_PvTable_tdl => {
        const result = this.generateDefaultTdl();
        result.channelNames = utilityOptions.channelNames as string[];
        result.channelValues = result.channelNames.map(() => undefined);
        result.channelSelects = result.channelNames.map(() => true);
        return result;
    };

    getTdlCopy = (newKey: boolean = true): Record<string, any> => {
        const result = super.getTdlCopy(newKey);
        result.fieldNames = [...this.getFieldlNames()];
        result.macros = structuredClone(this.getMacros().getArr());
        result.channelNames = this.getRows().getNames();
        result.channelValues = this.getRows().getValues();
        result.channelSelects = this.getRows().getSelects();
        const valueNames = this.getRows().getValueNames(this.createNameExpander);
        if (valueNames !== undefined) {
            result.channelValueNames = valueNames;
        }
        const valueTargets = this.getRows().getValueTargets();
        if (valueTargets !== undefined) {
            result.channelValueTargets = valueTargets;
        }
        return result;
    };

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new PvTableSidebar(this);
        }
    }
}
