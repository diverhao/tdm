import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { isEnterKey } from "../../helperWidgets/SharedElements/isEnterKey";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { isPhoebusWidget } from "../BaseWidget/phoebusState";
import { SpinnerSidebar } from "./SpinnerSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { calcTextAlign } from "../calcTextAlign";
import { canWriteNow } from "../canWriteNow";
import { findStepStart } from "../findStepStart";
import { canEditDraft, editDraft, findShownValue, startDraft, submitDraft, type type_valueDraft, useDraft, useFirstClick } from "../valueDraft";
import { SpinnerRule } from "./SpinnerRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { Channel_ACCESS_RIGHTS } from "../../../common/Epics";
import { placeStepSettings, StepSettings, type_StepSettingsInput } from "../../helperWidgets/SharedElements/StepSettings";
import { HoldRepeat } from "../../global/HoldRepeat";
import { defaultSpinnerTdl, type_Spinner_tdl } from "../../../common/types/type_widget_tdl";

export class Spinner extends BaseWidget {
    showSettings: boolean = false;
    readonly mouseDownDelay: number = 500; // ms

    // repeats the step while the mouse button is held on an arrow
    private readonly _holdRepeat = new HoldRepeat(this.mouseDownDelay, () => canWriteNow(this));
    // The arrow key that was pressed here and is still held. The mouse can bring the focus here while a key is held that was
    // pressed for another control.
    private _heldKey: string | undefined = undefined;

    _rules: BaseWidgetRules;

    constructor(widgetTdl: type_Spinner_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._rules = new BaseWidgetRules(this, widgetTdl, SpinnerRule);
    }

    jobsAsEditingModeBegins() {
        super.jobsAsEditingModeBegins();
        this.showSettings = false;
    }

    /** The PV may come back with another value, a held arrow must not change that one. */
    handleChannelDisconnected() {
        if (!this._hasFirstChannelValue()) {
            this.stopSteps();
        }
    }

    handleWriteProblem() {
        this.stopSteps();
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
                <>
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this.getSidebar()?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            // the settings are above the other widgets
            <div style={{ ...this.getElementBodyRawStyle(), ...(this.showSettings ? { zIndex: 1 } : {}) }}>
                <this._ElementAreaRaw></this._ElementAreaRaw>
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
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
                    whiteSpace: this.getAllText().wrapWord ? "normal" : "pre",
                    justifyContent: this.getAllText().horizontalAlign,
                    alignItems: this.getAllText().verticalAlign,
                    fontFamily: this.getAllText().fontFamily,
                    fontSize: this.getAllText().fontSize,
                    fontStyle: this.getAllText().fontStyle,
                    outline: this._getElementAreaRawOutlineStyle(),
                    position: "relative",
                    color: this._getElementAreaRawTextStyle(),
                    backgroundColor: this.getAllText()["invisibleInOperation"] ? "rgba(0,0,0,0)" : this._getElementAreaRawBackgroundStyle(),
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementSpinner></this._ElementSpinner>
                {this.showSettings ? <this._ElementSettings></this._ElementSettings> : null}
            </div>
        );
    };

    _ElementSpinner = () => {
        const spinnerRef = React.useRef<HTMLDivElement>(null);

        // no mouse up event arrives after the arrows have disappeared
        React.useEffect(() => this._holdRepeat.stop, []);

        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    width: "100%",
                    height: "100%",
                    position: "absolute",
                    left: 0,
                    top: 0,
                    opacity: this.getAllText()["invisibleInOperation"] === true && !g_widgets1.isEditing() ? 0 : 1,
                }}
            >
                <this._ValueInputForm
                    valueRaw={this.getFormattedChannelValue(this.getAllText().showUnit)}
                ></this._ValueInputForm>
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        width: "20%",
                        height: "100%",
                        position: "relative",
                    }}
                    ref={spinnerRef}
                    tabIndex={0}
                    onKeyDown={this.handleKeyDown}
                    onBlur={this.stopSteps}
                    // focus the element so that we can use keyboard event
                    onMouseEnter={(event) => {
                        if (!g_widgets1.isEditing()) {
                            event.preventDefault();
                            spinnerRef.current?.focus();
                        }
                    }}
                    onMouseLeave={() => {
                        spinnerRef.current?.blur();
                    }}
                >
                    <this._ElementArrow direction={"positive"}></this._ElementArrow>
                    <this._ElementArrow direction={"negative"}></this._ElementArrow>
                </div>
            </div>
        );
    };

    /**
     * Button that changes the value by one step
     */
    _ElementArrow = ({ direction }: { direction: "positive" | "negative" }) => {
        const { width, height } = this.getAllStyle();
        const arrowSize = Math.min(width * 0.2 * 0.2, height / 5);
        const isWritable = this._getChannelAccessRight() >= Channel_ACCESS_RIGHTS.READ_WRITE;
        return (
            <div
                style={{
                    display: "inline-flex",
                    width: "100%",
                    height: "50%",
                    justifyContent: "center",
                    alignItems: "center",
                    backgroundColor: "rgba(150,150,150,1)",
                    border: "solid 1px black",
                    boxSizing: "border-box",
                    cursor: isWritable || g_widgets1.isEditing() ? "pointer" : "not-allowed",
                }}
                onMouseDown={(event) => {
                    this.handleMouseDownOnArrow(event, direction);
                }}
                onMouseUp={this._holdRepeat.stop}
                onMouseLeave={this._holdRepeat.stop}
            >
                <div
                    style={{
                        width: 0,
                        height: 0,
                        borderLeft: `${arrowSize}px solid transparent`,
                        borderRight: `${arrowSize}px solid transparent`,
                        [direction === "positive" ? "borderBottom" : "borderTop"]: `${arrowSize}px solid black`,
                    }}
                ></div>
            </div>
        );
    };

    _ValueInputForm = ({ valueRaw }: { valueRaw: string }) => {
        const keyRef = React.useRef<HTMLInputElement>(null);
        const canEdit = canEditDraft(this);
        const [draft, setDraft] = useDraft<type_valueDraft>(keyRef, canEdit);
        const [leaveBox, handleMouseDown] = useFirstClick(keyRef, draft);
        const text = draft?.text ?? valueRaw;
        const shownValue = findShownValue(this);

        // see TextEntry
        const mustLeave = draft !== undefined && this.isDisabled();
        React.useEffect(() => {
            if (mustLeave) {
                keyRef.current?.blur();
            }
        }, [mustLeave]);

        const handleSubmit = (event: React.KeyboardEvent<HTMLInputElement>) => {
            event.currentTarget.blur();
            if (draft !== undefined) {
                submitDraft(this, draft, this.keepInLimits);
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

        return (
            <div style={{ width: "80%", height: "100%" }}>
                <input
                    ref={keyRef}
                    style={{
                        // a new Spinner has no highlight color, then the color of the element behind it stays visible
                        backgroundColor: (draft && this.getAllText().highlightBackgroundColor) ?? "rgba(0,0,0,0)",
                        border: "none",
                        width: "100%",
                        height: "100%",
                        padding: 0,
                        margin: 0,
                        textOverflow: "ellipsis",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        outline: "none",
                        textAlign: calcTextAlign(this.getAllText().horizontalAlign),
                        color: this._getElementAreaRawTextStyle(),
                        fontFamily: this.getAllStyle()["fontFamily"],
                        fontSize: this.getAllStyle()["fontSize"],
                        fontStyle: this.getAllStyle()["fontStyle"],
                        fontWeight: this.getAllStyle()["fontWeight"],
                    }}
                    onMouseOver={(event) => {
                        event.preventDefault();
                        if (!g_widgets1.isEditing()) {
                            this.showCursor(event.target as HTMLElement, () => canEditDraft(this) ? "text" : "not-allowed");
                        } else {
                            (event.target as HTMLElement).style["cursor"] = "default";
                        }
                    }}
                    onMouseOut={(event) => {
                        event.preventDefault();
                        this.resetCursor(event.target as HTMLElement);
                    }}
                    type="text"
                    name="value"
                    value={text}
                    onKeyDown={(event) => {
                        if (isEnterKey(event)) {
                            handleSubmit(event);
                        }
                    }}
                    onMouseDown={handleMouseDown}
                    onFocus={() => {
                        if (canEdit) {
                            setDraft(startDraft(this, valueRaw, shownValue));
                        }
                        keyRef.current?.select();
                    }}
                    onChange={(event) => {
                        event.preventDefault();
                        if (draft === undefined && !canEdit) {
                            return;
                        }
                        // the first key can come before the box is drawn with the focus
                        setDraft(editDraft(this, draft ?? startDraft(this, valueRaw, shownValue), event.target.value));
                    }}
                    onBlur={() => {
                        leaveBox();
                        setDraft(undefined);
                    }}
                />
            </div>
        );
    };

    _ElementSettings = () => {
        const channelValue = this._getChannelValue(true);
        return (
            <StepSettings
                value={typeof channelValue === "number" && Number.isFinite(channelValue) ? channelValue : undefined}
                stepSize={this.getAllText()["stepSize"]}
                style={{ ...placeStepSettings(this.getAllStyle(), "right"), fontSize: 15 }}
                onOk={this.applySettings}
                onCancel={this.closeSettings}
            />
        );
    };

    // ---------------------- change the PV by one step ----------------------

    handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
            return;
        }
        if (!canWriteNow(this)) {
            // the held key must not go on by itself when the control can be operated again
            this._heldKey = undefined;
            return;
        }
        // each write asks for a confirmation, so a held key counts once
        if (event.repeat && (this._heldKey !== event.key || this.getAllText()["confirmOnWrite"] === true)) {
            return;
        }
        this._heldKey = event.key;
        this.changeChannelValue(event.key === "ArrowUp" ? "positive" : "negative", event.repeat);
    };

    handleMouseDownOnArrow = (event: React.MouseEvent<HTMLDivElement>, direction: "positive" | "negative") => {
        event.preventDefault();
        if (event.button !== 0 || !canWriteNow(this)) {
            return;
        }
        if (this.getAllText()["confirmOnWrite"] === true) {
            // each write asks for a confirmation, so a held button counts once
            this.changeChannelValue(direction);
        } else {
            this._holdRepeat.start((isRepeat) => this.changeChannelValue(direction, isRepeat));
        }
    };

    /** End the steps of a held key or mouse button. */
    private stopSteps = () => {
        this._holdRepeat.stop();
        this._heldKey = undefined;
    };

    changeChannelValue = (direction: "positive" | "negative", isRepeat: boolean = false) => {
        const channelName = this.getChannelNames()[0];
        const channelValue = g_widgets1.getChannelsManager().getWidgetValue(channelName); // do not use raw = true option, enum value should not be expanded
        const stepSize = this.getAllText()["stepSize"];
        if (typeof channelValue !== "number" || typeof stepSize !== "number") {
            // a held arrow must not go on by itself when a lost PV comes back
            this.stopSteps();
            return;
        }
        const start = findStepStart(channelName, channelValue, isRepeat);
        if (start === undefined) {
            return;
        }
        const targetValue = direction === "positive" ? start + stepSize : start - stepSize;
        if (targetValue === start || !Number.isFinite(targetValue)) {
            // nothing changes with a step size of 0
            this.stopSteps();
            return;
        }
        this.putChannelValue(channelName, this.keepInLimits(targetValue));
    };

    /** A Spinner from a .bob file writes its limit instead of a number beyond it, as in Phoebus. */
    private keepInLimits = (value: string | number): string | number => {
        if (!isPhoebusWidget(this)) {
            return value;
        }
        const [low, high] = this.calcPvLimits();
        const number = typeof value === "number" ? value : this.readNumber(value);
        return number === undefined || (number >= low && number <= high) ? value : number < low ? low : high;
    };

    /** The number that the PV would get from this text. Undefined if this is not a number, the text is refused then. */
    private readNumber = (text: string): number | undefined => {
        try {
            const channel = g_widgets1.getChannelsManager().findChannel(this.getChannelNames()[0]);
            const input = channel?.parseInput(text, this.getInputOptions());
            return typeof input === "number" ? input : undefined;
        } catch {
            return undefined;
        }
    };

    // ------------------------------- settings -------------------------------

    openSettings = () => {
        this.showSettings = true;
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        g_flushWidgets();
    };

    closeSettings = () => {
        this.showSettings = false;
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        g_flushWidgets();
    };

    /**
     * Apply what the user edited in the settings. The PV is written only if its value was edited.
     */
    applySettings = ({ value, stepSize, problem }: type_StepSettingsInput) => {
        if (problem !== undefined) {
            this.showWriteProblem(this.getChannelNames()[0], problem);
            return;
        }
        if (value !== undefined && canWriteNow(this, Channel_ACCESS_RIGHTS.WRITE_ONLY)) {
            this.putChannelValue(this.getChannelNames()[0], this.keepInLimits(value));
        }
        if (stepSize !== undefined) {
            this.getText()["stepSize"] = stepSize;
        }
        this.closeSettings();
    };

    // --------------------------------- tdl ---------------------------------

    static generateDefaultTdl = (): type_Spinner_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultSpinnerTdl.type);
        return structuredClone({
            ...defaultSpinnerTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Spinner.generateDefaultTdl;

    // ------------------------------- sidebar -------------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new SpinnerSidebar(this);
        }
    }
}
