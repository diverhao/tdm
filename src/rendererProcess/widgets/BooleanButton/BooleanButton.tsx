import * as GlobalMethods from "../../../common/GlobalMethods";
import { Channel_ACCESS_RIGHTS } from "../../../common/Epics";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { isPhoebusWidget } from "../BaseWidget/phoebusState";
import { BooleanButtonSidebar } from "./BooleanButtonSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BooleanButtonRule } from "./BooleanButtonRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { calcButtonOutline } from "../calcButtonOutline";
import { calcTextAlign } from "../calcTextAlign";
import { isHotSpot } from "../isHotSpot";
import { deepMerge } from "../../../common/GlobalMethods";
import { type_BooleanButton_tdl, defaultBooleanButtonTdl } from "../../../common/types/type_widget_tdl";
import { findPushProblem, findWriteTarget, holdItem, releaseItem, toggleItem, writeItem } from "../BaseWidget/twoStateWrite";

export class BooleanButton extends BaseWidget {

    _rules: BaseWidgetRules;
    _itemNames: string[];
    _itemColors: string[];
    _itemValues: (number | string)[];

    // draw the button pressed once after a click, before the PV follows
    buttonPressed: boolean = false;
    forceUpdateButton = (_input: {}) => { };

    constructor(widgetTdl: type_BooleanButton_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._itemNames = deepMerge(defaultBooleanButtonTdl.itemNames, widgetTdl.itemNames);
        this._itemColors = deepMerge(defaultBooleanButtonTdl.itemColors, widgetTdl.itemColors);
        this._itemValues = deepMerge(defaultBooleanButtonTdl.itemValues, widgetTdl.itemValues);
        // ensure the same number of states
        const numStates = 2;
        this._itemNames.splice(numStates);
        this._itemColors.splice(numStates);
        this._itemValues.splice(numStates);

        this._rules = new BaseWidgetRules(this, widgetTdl, BooleanButtonRule);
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

        // The translucent fallback needs to show the display behind both layers of the button.
        const showFallback = isPhoebusWidget(this) && !this.getAllText()["showLED"] && !g_widgets1.isEditing() && !this._hasFirstChannelValue();
        const bodyStyle = this.getElementBodyRawStyle();
        if (showFallback) {
            bodyStyle.backgroundColor = "transparent";
        }

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={bodyStyle}>
                    <this._ElementArea showFallback={showFallback} />
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = ({ showFallback }: { showFallback: boolean }): React.JSX.Element => {
        const allText = this.getAllText();
        const whiteSpace = allText.wrapWord ? "normal" : "pre";
        const outline = this._getElementAreaRawOutlineStyle();
        const backgroundColor = showFallback ? "transparent" : this._getElementAreaRawBackgroundStyle();
        const alignItems = allText["verticalAlign"];
        const justifyContent = allText["horizontalAlign"];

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
                    outline: outline,
                    backgroundColor: backgroundColor,
                    alignItems: alignItems,
                    justifyContent: justifyContent,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementBooleanButton></this._ElementBooleanButton>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementBooleanButton = () => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        const [, forceUpdate] = React.useState({});
        this.forceUpdateButton = forceUpdate;

        // styles
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const showLED = allText["showLED"];
        const width = allStyle["width"];
        const height = allStyle["height"];

        // LED circle
        const alignItems = allText["verticalAlign"];
        const justifyContent = allText["horizontalAlign"];
        const ledCircleDiameter = Math.min(width, height) * 0.5;

        // color and text
        const itemIndex = this.calcItemIndex();
        const itemColor = this.calcRuleColor(itemIndex) || this.calcItemColor();
        // without a value a button of Phoebus is off
        const itemText = this.calcRuleItemText(itemIndex ?? (isPhoebusWidget(this) ? 0 : undefined)) ?? this.calcItemText();
        // without the LED the whole button shows the color of the item
        const buttonColor = showLED === true ? undefined : itemColor;

        // 3D shadow
        // it is forced once after the mouse button went down, otherwise it follows the PV value
        const isPressed = this.buttonPressed || this.calcIsPressed(itemIndex);
        this.buttonPressed = false;
        const threeDStyle = this.get3dButtonStyle(isPressed, buttonColor);
        const outline = calcButtonOutline(this.getAllText()["appearance"]);

        const ledTextSpacing = itemText.trim() === "" ? 0 : 4;

        return (
            <div
                ref={elementRef}
                // 3D shadow, background color
                style={{
                    display: "inline-flex",
                    alignItems: alignItems,
                    justifyContent: justifyContent,
                    // a text with several lines
                    textAlign: calcTextAlign(justifyContent),
                    // the contemporary look has the color in its 3D style
                    backgroundColor: allText["appearance"] === "traditional" ? buttonColor : undefined,
                    outline: outline,
                    overflow: "hidden",
                    ...threeDStyle,
                    width: "100%",
                    height: "100%",
                    boxSizing: "border-box",
                }}
                onMouseDown={this.handleMouseDownOnButton}
                // do not use onMouseOver, which also applies to the children elements
                onMouseEnter={(event) => this.hanldeMouseEnterWriteWidget(event, elementRef)}
                // do not use onMouseOut
                onMouseLeave={(event) => {
                    this.handleMouseLeaveWriteWidget(event, elementRef);
                    if (elementRef.current !== null) {
                        elementRef.current.style["outline"] = outline;
                    }
                }}
            >
                {showLED === true ?
                    <div
                        style={{
                            minWidth: ledCircleDiameter,
                            minHeight: ledCircleDiameter,
                            maxWidth: ledCircleDiameter,
                            maxHeight: ledCircleDiameter,
                            display: "inline-flex",
                            borderRadius: "50%",
                            backgroundColor: itemColor,
                            border: "solid 1px rgba(30,30,30,1)",
                            marginRight: ledTextSpacing,
                        }}
                    ></div>
                    : null}
                {itemText}
            </div>
        );
    };

    // -------------------- helper functions ----------------

    /**
     * The color that a rule gives to the present item, undefined if there is no such rule
     */
    private calcRuleColor = (itemIndex: number | undefined): string | undefined => {
        const { offColor, onColor } = this.getRulesText();
        return itemIndex === 0 ? offColor : itemIndex === 1 ? onColor : undefined;
    };

    /**
     * The button is pressed for each value that is not item 0. In operating mode a PV without a value, for example a
     * disconnected one, leaves it released.
     */
    private calcIsPressed = (itemIndex: number | undefined): boolean => {
        return itemIndex !== 0 && (g_widgets1.isEditing() || this._hasFirstChannelValue());
    };

    /**
     * Write the PV when the mouse button goes down. In the "Push" modes the other item is written when it goes up.
     */
    handleMouseDownOnButton = (event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault();
        // left button only
        if (event.button !== 0) {
            return;
        }
        // do nothing during editing
        if (g_widgets1.isEditing()) {
            return;
        }
        // write permission
        if (this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.READ_WRITE) {
            return;
        }
        if (!g_widgets1.getChannelsManager().findChannel(this.getChannelNames()[0])?.isConnected()) {
            return;
        }
        // not an array
        const currentValue = this._getChannelValue(true);
        if (typeof currentValue !== "number" && typeof currentValue !== "string") {
            return;
        }

        const buttonMode = this.getAllText()["mode"];
        if (buttonMode !== "Toggle" && this.getAllText()["confirmOnWrite"] === true) {
            // the answer comes when the button is up again, then nothing would take the write back
            this.showWriteProblem(this.getChannelNames()[0],
                "a push button cannot ask for a confirmation. Set its mode to Toggle or switch off the confirmation");
            return;
        }
        if (buttonMode === "Toggle") {
            toggleItem(this);
            this.holdButton(() => { });
        } else if (buttonMode === "Push" || buttonMode === "Push (inverted)") {
            const itemAfterPress = buttonMode === "Push" ? 0 : 1;
            const target = findWriteTarget(this);
            const problem = findPushProblem(this, target, itemAfterPress);
            if (problem !== undefined) {
                this.showWriteProblem(target.channelName, problem);
                return;
            }
            this.holdButton(() => {
                void releaseItem(this, target, itemAfterPress);
                g_widgets1.getChannelsManager().releasePushButton(this.getWidgetKey());
            });
            // before the press is written: the connection may break at any time
            holdItem(this, target, itemAfterPress);
            writeItem(this, target, 1 - itemAfterPress);
        } else {
            return;
        }

        this.buttonPressed = true;
        this.forceUpdateButton({});
    };

    /**
     * Wait until the mouse button goes up, then write the release item. The button must not stay pressed, so this does
     * not depend on where the pointer is. It also ends when the window loses the focus or is closed, and before the PV
     * is released.
     */
    private holdButton = (writeRelease: () => void) => {
        const channelsManager = g_widgets1.getChannelsManager();

        const release = () => {
            window.removeEventListener("mouseup", handleMouseUp, true);
            window.removeEventListener("mousedown", release, true);
            window.removeEventListener("blur", release);
            window.removeEventListener("pagehide", release);
            channelsManager.setLastWrite(this.getWidgetKey(), undefined);
            writeRelease();
            this.forceUpdateButton({});
        };
        const handleMouseUp = (event: MouseEvent) => {
            if (event.button === 0) {
                release();
            }
        };

        window.addEventListener("mouseup", handleMouseUp, true);
        // another mouse button can open a menu, then the page does not see that this one goes up
        window.addEventListener("mousedown", release, true);
        window.addEventListener("blur", release);
        window.addEventListener("pagehide", release);
        channelsManager.setLastWrite(this.getWidgetKey(), release);
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_BooleanButton_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultBooleanButtonTdl.type);
        return structuredClone({
            ...defaultBooleanButtonTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = BooleanButton.generateDefaultTdl;

    // override
    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        result["itemColors"] = structuredClone(this.getItemColors());
        result["itemNames"] = structuredClone(this.getItemNames());
        result["itemValues"] = structuredClone(this.getItemValues());
        return result;
    }

    // -------------------- mouse while invisible ----------------

    protected reactsWhileInvisible(): boolean {
        return isHotSpot(this);
    }

    // --------------------- getters -------------------------

    // override
    getItemNames() {
        return this._itemNames;
    };
    getItemColors() {
        return this._itemColors;
    };
    getItemValues() {
        return this._itemValues;
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new BooleanButtonSidebar(this);
        }
    }
}
