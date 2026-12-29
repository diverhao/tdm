import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { ChannelSeverity } from "../../../common/Epics";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { ActionButtonSidebar } from "./ActionButtonSidebar";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { ActionButtonRule } from "./ActionButtonRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { calcButtonOutline } from "../calcButtonOutline";
import { calcTextAlign } from "../calcTextAlign";
import { isHotSpot } from "../isHotSpot";
import { Log } from "../../../common/Log";
import {
    type_ActionButton_tdl,
    type_actions_tdl,
    type_action_opendisplay_tdl,
    type_action_writepv_tdl,
    type_action_executecommand_tdl,
    type_action_openwebpage_tdl,
    type_action_closedisplaywindow,
    defaultActionButtonTdl,
} from "../../../common/types/type_widget_tdl";
import { Macros } from "../../../common/Macros";
import { confirmAction } from "../BaseWidget/confirmAction";
import { getCurrentTdlFolder } from "../BaseWidget/currentTdlFolder";
import type { ChannelsManager, RendererChannel } from "../../channel/ChannelsManager";

// A number may be followed by its unit. Only the channel's parser decides what the PV will get.
const hasFraction = (input: string) => input.split(",").some(part => {
    const number = Number.parseFloat(part);
    return Number.isFinite(number) && !Number.isInteger(number);
});

export class ActionButton extends BaseWidget {

    _rules: BaseWidgetRules;

    // the <select /> component costs huge amount of resources during rendering
    // each such component takes about 2 ms to render, which is one order of magnitude 
    // more than a regular component. That means if a display has 500 such components,
    // it may cost 1 second to render them, which is unacceptable.
    // In here we delay the render of <select /> components until all widgets are rendered
    private dropDownActivated: boolean = false;
    private setDropDownActivated: (activated: boolean) => void = () => { };

    _actions: type_actions_tdl;

    constructor(widgetTdl: type_ActionButton_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._rules = new BaseWidgetRules(this, widgetTdl, ActionButtonRule);

        this._actions = structuredClone(widgetTdl.actions);
    }

    // A single Write PV is a control for that target. A menu still connects on demand.
    private writeTarget?: string;
    private drawnDisconnected = false;

    override processChannelNames() {
        const actions = this.getActions();
        const action = actions[0];
        const name = actions.length === 1 && action.type === "WritePV" ? (action as type_action_writepv_tdl).channelName : undefined;
        const target = name === undefined || g_widgets1.isEditing() ? undefined : this.expandMacros(name).trim();
        // An internal PV is always connected. Its first user creates it, and only a widget with a declaration such as
        // loc://a = 3 gives it its initial value.
        this.writeTarget = target !== undefined && /^(loc|glb):\/\//.test(target) ? undefined : target;
        super.processChannelNames(true, name && this.writeTarget ? [name] : []);
    }

    private isWriteDisconnected(): boolean {
        return this.writeTarget !== undefined && !g_widgets1.isEditing()
            && g_widgets1.getChannelsManager().getWidgetSeverity(this.writeTarget) === ChannelSeverity.NOT_CONNECTED;
    }

    override isDisabled(): boolean {
        return super.isDisabled() || this.isWriteDisconnected();
    }

    override isChangedByNewData(): boolean {
        // The widget may also have a different PV for its label or alarm.
        return this.drawnDisconnected !== this.isWriteDisconnected() || super.isChangedByNewData();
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
        this.drawnDisconnected = this.isWriteDisconnected();
        const bodyStyle = this.getElementBodyRawStyle();
        if (this.drawnDisconnected && !this.isInvisible()) {
            // Dim the face, keeping the disconnect outline at full opacity.
            bodyStyle.backgroundColor = "transparent";
            bodyStyle.opacity = 1;
            // React would clear these three properties of the widget if it had to remove "outline" after the reconnection
            const [outlineStyle, outlineWidth, outlineColor] = this._getElementAreaRawOutlineStyle(ChannelSeverity.NOT_CONNECTED, this.writeTarget).split(" ");
            Object.assign(bodyStyle, { outlineStyle, outlineWidth, outlineColor });
        }

        // in contemporary style, the button has round corners
        const borderRadius = this.getAllText()["appearance"] === "traditional" ? 0 : 3;

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={{ ...bodyStyle, borderRadius: borderRadius }}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {

        const allText = this.getAllText();

        const whiteSpace = allText.wrapWord ? "pre-line" : "pre";
        const justifyContent = allText.horizontalAlign;
        const alignItems = allText.verticalAlign;
        const outline = this.drawnDisconnected ? "none" : this._getElementAreaRawOutlineStyle();
        const color = this._getElementAreaRawTextStyle();
        const borderRadius = this.getAllText()["appearance"] === "traditional" ? 0 : 3;
        const backgroundColor = this._getElementAreaRawBackgroundStyle();

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: "visible",
                    whiteSpace: whiteSpace,
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    outline: outline,
                    opacity: this.drawnDisconnected ? 0.4 : 1,
                    cursor: this.drawnDisconnected ? "not-allowed" : undefined,
                    color: color,
                    borderRadius: borderRadius,
                    backgroundColor: backgroundColor,
                }}
                aria-disabled={this.isDisabled()}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementActionButton></this._ElementActionButton>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    /**
     * If there is 0 action, show getAllText()["text"]. Click does not have any response. <br>
     *
     * If there is 1 action, show this action's name. Click the button will execute this action. <br>
     *
     * If there are more than 1 action, show getAllText()["text"]. Click the button will show the dropdown menu, after clicking the
     * dropdown menu item, the action is executed, and the button continue showing getAllText()["text"] <br>
     */
    _ElementActionButton = () => {
        const elementRef = React.useRef<HTMLDivElement>(null);

        // 3D shadow, its color covers the background of the outer element
        const threeDStyle = this.get3dButtonStyle(false, this._getElementAreaRawBackgroundStyle());

        const outline = calcButtonOutline(this.getAllText()["appearance"]);

        return (
            <div
                ref={elementRef}
                style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    alignItems: "center",
                    ...threeDStyle,
                    // override the threeDStyle width and height
                    width: "100%",
                    height: "100%",
                    outline: outline,
                    boxSizing: "border-box",
                    // Keep hover feedback and clicks off the disabled face. The outer area still receives right clicks.
                    pointerEvents: this.drawnDisconnected ? "none" : undefined,
                }}
                // do not use onMouseOver, which also applies to the children elements
                onMouseEnter={(event: React.MouseEvent) => this.hanldeMouseEnterWriteWidget(event, elementRef, false)}
                // do not use onMouseOut
                onMouseLeave={(event: React.MouseEvent) => {
                    this.handleMouseLeaveWriteWidget(event, elementRef);
                    if (elementRef.current !== null) {
                        elementRef.current.style["outline"] = outline;
                    }
                }}
            >

                <this._ElementActionButtonText></this._ElementActionButtonText>
                <this._ElementActionButtonMulti></this._ElementActionButtonMulti>
            </div>
        );
    };

    /** 
     * label text, 
     * 
     * (possible) dropdown arrow, and 
     * 
     * mousedown event handler for single action 
     */
    _ElementActionButtonText = () => {
        const allText = this.getAllText();
        const appearance = allText["appearance"];
        const numActions = this.getActions().length;
        const showDropDownArrow = appearance === "contemporary" && numActions > 1;
        const justifyContent = allText["horizontalAlign"];
        const alignItems = allText["verticalAlign"];

        // expand macros
        const rawText = this.getAllText()["text"];
        const macros = this.getAllMacros();
        // "\\n" is "\n"
        const buttonText = BaseWidget.expandChannelName(rawText, macros).replaceAll("\\n", "\n");

        return (
            <div
                style={{
                    outlineStyle: "none",
                    outlineWidth: 0,
                    outlineColor: "rgba(0,0,0,0)",
                    display: "inline-flex",
                    width: "100%",
                    height: "100%",
                    overflow: "hidden",
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    // a text with several lines
                    textAlign: calcTextAlign(justifyContent),
                }}
                onMouseDown={(event: React.MouseEvent) => {
                    if (numActions !== 1) {
                        return;
                    }
                    this.handleMouseDownOnSingleButton(event);
                }}
            >
                {/* text */}
                {showDropDownArrow ? <span style={{ minWidth: 0, overflow: "hidden" }}>{buttonText}</span> : buttonText}
                {/* dropdown arrow */}
                {showDropDownArrow ?
                    <img src={`${getBasePath()}/webpack/resources/webpages/arrowDown-thin.svg`}
                        style={{
                            width: this.getAllStyle()["fontSize"] * 0.7,
                            height: this.getAllStyle()["fontSize"] * 0.7,
                            marginLeft: 5,
                            flexShrink: 0,
                            display: "inline-flex",
                        }}
                    ></img>
                    : null}
            </div>

        )
    }

    _ElementActionButtonMulti = () => {
        // A closed native select fires change for each prefix match. Preview those matches until Enter.
        const navigating = React.useRef(false);
        const [choice, setChoice] = React.useState("-1");
        // the widget may have been activated before its first render
        const [dropDownActivated, setDropDownActivated] = React.useState(this.dropDownActivated);
        this.setDropDownActivated = setDropDownActivated;
        const numActions = this.getActions().length;
        const isDisabled = this.isDisabled();
        const isInvisible = this.isInvisible();
        const cancel = () => {
            navigating.current = false;
            setChoice("-1");
        };
        const commit = (value: string) => {
            cancel();
            const index = parseInt(value, 10);
            if (g_widgets1.isEditing() || this.isHidden() || (isInvisible && !this.reactsWhileInvisible())) return;
            if (index >= 0) this.executeAction(index);
        };
        // A select can lose focus without a blur event when disabled.
        const canPreview = !isDisabled && !isInvisible && !this.isHidden() && !g_widgets1.isEditing();
        React.useEffect(() => {
            if (!canPreview) cancel();
        }, [canPreview]);

        if (numActions <= 1) {
            return null;
        }

        if (dropDownActivated === false) {
            return null;
        }

        return (
            <select
                value={choice}
                disabled={isDisabled}
                tabIndex={isInvisible ? -1 : undefined}
                style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    outline: "none",
                    border: "none",
                    width: "100%",
                    height: "100%",
                    backgroundColor: choice === "-1" ? "transparent" : "Canvas",
                    color: "CanvasText",
                    // only for the preview, the entries of the open menu keep the font of the system
                    font: choice === "-1" ? undefined : "inherit",
                    MozAppearance: "none",
                    WebkitAppearance: "none",
                    overflow: "hidden",
                    cursor: "inherit",
                    // the button behind it shows with its cursor that it is disabled
                    pointerEvents: isDisabled ? "none" : undefined,
                }}
                onBlur={cancel}
                onMouseDown={cancel}
                onKeyDown={(event) => {
                    if (!canPreview) {
                        if (event.key !== "Tab" && event.key !== "Escape") event.preventDefault();
                        return;
                    }
                    if (event.key === "Escape" || (event.key === "Enter" && (choice !== "-1" || event.repeat))) {
                        event.preventDefault();
                        // Reset the native type-ahead buffer too, so another search can start immediately.
                        event.currentTarget.blur();
                        event.currentTarget.focus({ preventScroll: true });
                        if (event.key === "Enter" && !event.repeat) commit(choice);
                        return;
                    }
                    // These keys open the menu, which then takes the key-up. What is chosen there is carried out at once.
                    const opensMenu = (event.key === " " && choice === "-1")
                        || (event.key.startsWith("Arrow") && (event.altKey || g_widgets1.getRoot().getDisplayWindowClient().getOsType() === "darwin"));
                    navigating.current = !opensMenu && (event.key.length === 1
                        || ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key));
                }}
                onKeyUp={() => { navigating.current = false; }}
                onChange={(event) => {
                    if (navigating.current) setChoice(event.target.value);
                    else commit(event.target.value);
                }}
            >

                {/* empty option */}
                <option
                    disabled
                    value={`-1`}
                ></option>

                {/* actions */}
                {this.getActions().map((action, index) => {
                    return (
                        <option
                            key={`${action["type"]}-${action["label"]}-${index}`}
                            value={`${index}`}
                        >
                            {this.expandMacros(action["label"])}
                        </option>
                    );
                })}
            </select>

        )
    }

    // -------------------- mouse and dropdown menu ----------------

    /** Render the dropdown menu, a button with one action or no action has none. */
    activateDropDown = () => {
        // both the display and the button itself take care of it when a display is opened
        if (this.dropDownActivated) {
            return;
        }
        this.dropDownActivated = true;
        this.setDropDownActivated(true);
    }

    handleMouseDownOnSingleButton = (event: React.MouseEvent) => {
        event.preventDefault();
        // left button only
        if (g_widgets1.isEditing() || event.button !== 0) {
            return;
        }
        this.executeAction(0);
    }

    // -------------------- actions ----------------

    executeAction = (index: number) => {

        const tdl = this.getActions()[index];
        if (tdl === undefined || this.isDisabled()) {
            return;
        }

        const type = tdl["type"];
        if (type === "OpenDisplay") {
            this.openDisplay(index);
        } else if (type === "WritePV") {
            void this.writePv(index);
        } else if (type === "OpenWebPage") {
            this.openWebpage(index);
        } else if (type === "ExecuteCommand") {
            this.executeCommand(index);
        } else if (type === "CloseDisplayWindow") {
            this.closeDisplayWindow(index);
        }
    }

    openDisplay = (index: number) => {
        const displayConfig = this.getActions()[index] as type_action_opendisplay_tdl;
        const { tdlFileName, macros } = this.resolveDisplayFile(displayConfig);
        // the display must be in "operating" mode to open another display
        const mode = "operating";
        const editable = g_widgets1.getRoot().getEditable();

        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const currentTdlFolder = getCurrentTdlFolder(this);
        const options = { macros: macros, currentTdlFolder: currentTdlFolder, editable: editable };
        if (displayConfig["openInSameWindow"] === true) {
            displayWindowClient.getDisplayWindowFile().openTdlFileInThisWindow(tdlFileName, options);
        } else if (displayWindowClient.getMainProcessMode() === "desktop") {
            displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
                tdlFileNames: [tdlFileName],
                mode: mode,
                windowId: displayWindowClient.getWindowId(),
                ...options,
            });
        } else {
            // web mode
            displayWindowClient.getDisplayWindowFile().openServerTdlFileInWebMode(tdlFileName, options);
        }
    };

    /**
     * The file name and the macros of a linked display, both are filled in with all macros of this widget.
     *
     * The new display gets the macros of the action. With "Use parent macros" it also gets all macros of this
     * widget, the macros of the action come first.
     */
    resolveDisplayFile = (action: type_action_opendisplay_tdl) => {
        const parentMacros = this.getAllMacros();
        // a hand-written file can lack the macros
        const actionMacros = new Macros(action["externalMacros"] ?? []).expandValues(parentMacros);
        const allMacros = Macros.fromMacros(actionMacros, parentMacros);
        return {
            tdlFileName: BaseWidget.expandChannelName(action["fileName"], allMacros),
            macros: (action["useParentMacros"] ? allMacros : actionMacros).getArr(),
        };
    }

    writePv = async (index: number) => {
        const tdl = this.getActions()[index] as type_action_writepv_tdl;
        // the macros of this widget, they can differ from those of the window inside an EmbeddedDisplay
        const channelName = this.expandMacros(tdl["channelName"]).trim();
        const channelValue = this.expandMacros(tdl["channelValue"]);
        if (channelName === "") {
            Log.error("There is no PV name in the action", tdl["label"]);
            return;
        }
        const channelsManager = g_widgets1.getChannelsManager();
        const ipcManager = g_widgets1.getRoot().getDisplayWindowClient().getIpcManager();
        // Integer PVs truncate fractions. A menu can have no monitor for this target, so learn its
        // type before asking. Plain whole numbers and labels do not need a preliminary connection.
        let confirmedValue: string | undefined;
        if (tdl.confirmOnWrite && !/^(loc|glb):\/\//.test(channelName) && hasFraction(channelValue)) {
            const owner = GlobalMethods.generateWidgetKey("confirmation");
            const channel = channelsManager.createChannel(channelName, owner);
            if (!channel) {
                this.showWriteProblem(channelName, "it is not a valid PV name");
                return;
            }
            try {
                const ready = !channel.needsMetadata() || await channel.getMeta(3);
                if (g_widgets1.getBaseWidget(this.getWidgetKey()) !== this || g_widgets1.isEditing() || this.isDisabled()) return;
                if (!ready || !channel.isConnected()) {
                    this.showWriteProblem(channelName, "the PV is not connected");
                    return;
                }
                confirmedValue = this.valueForConfirmation(channel, channelValue);
            } finally {
                channel.destroy(owner);
            }
        }
        confirmAction(ipcManager, tdl, `You are about to change ${channelName} to ${confirmedValue ?? channelValue}`, () => {
            void this.writeToChannel(channelsManager, channelName, channelValue, confirmedValue);
        });
    };

    private valueForConfirmation(channel: RendererChannel, input: string): string {
        // Preserve text and state names, even if they look like numbers.
        if (channel.getEnumChoices().length > 0) return input;
        try {
            const value = channel.parseInput(input);
            if (typeof value === "number" && value !== Number.parseFloat(input)) return String(value);
            if (Array.isArray(value) && value.every(item => typeof item === "number")) {
                const parts = input.split(",");
                if (value.some((item, i) => item !== Number.parseFloat(parts[i]))) return value.join(", ");
            }
        } catch {
            // writeOnce reports invalid input. A menu may still need the choices of a PVA enum.
        }
        return input;
    }

    /** A menu target may need a connection. A single action can reuse its monitor. */
    private writeToChannel = async (channelsManager: ChannelsManager, channelName: string, value: string, confirmedValue?: string) => {
        // the display can be replaced or edited while the user is asked or while the PV is searched
        const isOver = () => channelsManager !== g_widgets1.getChannelsManager() || g_widgets1.isEditing();
        if (isOver()) {
            return;
        }
        const findCancelReason = () => {
            // for example an Embedded Display shows another file now
            const isRemoved = g_widgets1.getBaseWidget(this.getWidgetKey()) !== this;
            if (isRemoved) return "the button is not on the display any more";
            if (this.isDisabled()) return "the button is disabled now";
            // The PV may have reconnected with a different type since the confirmation.
            if (confirmedValue !== undefined) {
                const channel = channelsManager.findChannel(channelName);
                if (channel?.isConnected() && !channel.needsMetadata()) {
                    const currentValue = this.valueForConfirmation(channel, value);
                    if (currentValue !== confirmedValue) return `this would now set it to ${currentValue} instead of ${confirmedValue}`;
                }
            }
            return undefined;
        };
        const problem = findCancelReason() ?? await channelsManager.writeOnce(channelName, value, this.getWidgetKey(), undefined, findCancelReason);
        if (problem === undefined || isOver()) {
            return;
        }
        g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox({
            info: {
                messageType: "error",
                humanReadableMessages: [`Failed to change ${channelName} to ${value}: ${problem}.`],
                rawMessages: [],
            },
        });
    };

    openWebpage = (index: number) => {
        const mainProcessMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode();
        const tdl = this.getActions()[index] as type_action_openwebpage_tdl;
        const url = this.expandMacros(tdl["url"]);
        if (mainProcessMode === "desktop") {
            const ipcManager = g_widgets1.getRoot().getDisplayWindowClient().getIpcManager();
            ipcManager.sendFromRendererProcess("open-webpage", { url: url });
        } else {
            window.open(url, "_blank", "noopener,noreferrer");
        }
    };

    executeCommand = (index: number) => {
        const text = this.getActions()[index] as type_action_executecommand_tdl;
        const command = this.expandMacros(text["command"]);
        if (command === undefined || command === null || command.trim() === "") {
            Log.error("Cannot execute command", command);
            return;
        }
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const ipcManager = displayWindowClient.getIpcManager();
        const displayWindowId = displayWindowClient.getWindowId();
        confirmAction(ipcManager, text, "You are about to execute command " + command, () => {
            if (g_widgets1.getBaseWidget(this.getWidgetKey()) !== this) {
                ipcManager.showError(["The button is not on the display any more, so nothing was done."]);
                return;
            }
            if (this.isDisabled()) {
                ipcManager.showError(["The button is disabled now, so nothing was done."]);
                return;
            }
            ipcManager.sendFromRendererProcess("execute-command", {
                displayWindowId: displayWindowId,
                command: command,
            });
        });
    };

    /** In web mode TDM runs on the server for all visitors, so only the page of this display can be closed. */
    closeDisplayWindow = (index: number) => {
        const tdl = this.getActions()[index] as type_action_closedisplaywindow;
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const ipcManager = displayWindowClient.getIpcManager();
        if (displayWindowClient.getMainProcessMode() === "web") {
            const displayWindowFile = displayWindowClient.getDisplayWindowFile();
            displayWindowFile.askBeforeReplacing("Save changes to this display before closing?", displayWindowFile.closePage);
        } else if (tdl["quitTDM"] === true) {
            // the main process asks first if there are modified displays
            ipcManager.sendFromRendererProcess("quit-tdm-process", { confirmToQuit: false });
        } else {
            ipcManager.sendFromRendererProcess("close-window", { displayWindowId: displayWindowClient.getWindowId() });
        }
    };

    /** Fill in the macros of this widget. Unknown macros stay as they are, a command may have a "$(...)" of the shell. */
    private expandMacros = (text: string): string => {
        return BaseWidget.expandChannelName(text, this.getAllMacros());
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_ActionButton_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultActionButtonTdl.type);
        return structuredClone({
            ...defaultActionButtonTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = ActionButton.generateDefaultTdl;

    getTdlCopy(newKey: boolean = true) {
        const result = super.getTdlCopy(newKey);
        result["actions"] = structuredClone(this.getActions());
        return result;
    }

    // -------------------- mouse while invisible ----------------

    protected reactsWhileInvisible(): boolean {
        return isHotSpot(this);
    }

    // --------------------- getters -------------------------

    getActions = () => {
        return this._actions;
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ActionButtonSidebar(this);
        }
    };

    handleSelectAFile = (options: Record<string, any>, fileName: string) => {
        const itemIndex = options["itemIndex"];
        const sidebar = this.getSidebar();
        if (typeof itemIndex === "number" && sidebar !== undefined) {
            (sidebar as ActionButtonSidebar).setBeingUpdatedItemIndex(itemIndex);
            sidebar.updateFromWidget(undefined, "select-a-file", fileName);
        }
    };

    // -------------------- editing and operating mode ----------------

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        // for newly created widget, the dropdown can only be activated here
        if (this.getActions().length > 1 && !this.dropDownActivated) {
            this.addSchedule(setTimeout(this.activateDropDown, 50 + Math.random() * 150));
        }
    }
}
