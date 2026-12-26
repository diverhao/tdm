import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { isEnterKey } from "../../helperWidgets/SharedElements/isEnterKey";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { SpinnerSidebar } from "./SpinnerSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { calcTextAlign } from "../calcTextAlign";
import { canWriteNow } from "../canWriteNow";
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
                    onBlur={this._holdRepeat.stop}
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
        const [value, setValue] = React.useState(valueRaw);
        const isFocused = React.useRef<boolean>(false);
        const keyRef = React.useRef<HTMLInputElement>(null);

        React.useEffect(() => {
            setValue((oldValue: string) => {
                if (isFocused.current) {
                    return oldValue;
                } else {
                    return valueRaw;
                }
            });
        }, [valueRaw]);

        const handleSubmit = (event: React.KeyboardEvent<HTMLInputElement>) => {
            event.currentTarget.blur();
            if (this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.WRITE_ONLY) {
                return;
            }
            this.putChannelValue(this.getChannelNames()[0], value);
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
                        backgroundColor: "rgba(0,0,0,0)",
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
                            if (this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.WRITE_ONLY) {
                                (event.target as HTMLElement).style["cursor"] = "not-allowed";
                            } else {
                                (event.target as HTMLElement).style["cursor"] = "text";
                            }
                        } else {
                            (event.target as HTMLElement).style["cursor"] = "default";
                        }
                    }}
                    onMouseOut={(event) => {
                        event.preventDefault();
                        (event.target as HTMLElement).style["cursor"] = "default";
                    }}
                    type="text"
                    name="value"
                    value={value}
                    onKeyDown={(event) => {
                        if (isEnterKey(event)) {
                            handleSubmit(event);
                        }
                    }}
                    onFocus={(event) => {
                        isFocused.current = true;
                        keyRef.current?.select();
                        event.target.style["backgroundColor"] = this.getAllText().highlightBackgroundColor;
                    }}
                    onChange={(event) => {
                        event.preventDefault();
                        if (this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.WRITE_ONLY) {
                            return;
                        }
                        setValue(event.target.value);
                    }}
                    onBlur={(event) => {
                        isFocused.current = false;
                        setValue(valueRaw);
                        event.target.style["backgroundColor"] = `rgba(0,0,0,0)`;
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
        if ((event.key !== "ArrowUp" && event.key !== "ArrowDown") || !canWriteNow(this)) {
            return;
        }
        // each write asks for a confirmation, so a held key counts once
        if (event.repeat && this.getAllText()["confirmOnWrite"] === true) {
            return;
        }
        this.changeChannelValue(event.key === "ArrowUp" ? "positive" : "negative");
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
            this._holdRepeat.start(() => this.changeChannelValue(direction));
        }
    };

    changeChannelValue = (direction: "positive" | "negative") => {
        const channelName = this.getChannelNames()[0];
        const channelValue = g_widgets1.getChannelsManager().getWidgetValue(channelName); // do not use raw = true option, enum value should not be expanded
        const stepSize = this.getAllText()["stepSize"];
        if (typeof channelValue !== "number" || typeof stepSize !== "number") {
            // a held arrow must not go on by itself when a lost PV comes back
            this._holdRepeat.stop();
            return;
        }
        const targetValue = direction === "positive" ? channelValue + stepSize : channelValue - stepSize;
        if (Number.isFinite(targetValue)) {
            this.putChannelValue(channelName, targetValue);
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
    applySettings = ({ value, stepSize }: type_StepSettingsInput) => {
        if (value !== undefined && canWriteNow(this, Channel_ACCESS_RIGHTS.WRITE_ONLY)) {
            this.putChannelValue(this.getChannelNames()[0], value);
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
