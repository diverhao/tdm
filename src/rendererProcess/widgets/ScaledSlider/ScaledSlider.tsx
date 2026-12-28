import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { Channel_ACCESS_RIGHTS } from "../../../common/Epics";
import { g_widgets1, getMouseEventClientX, getMouseEventClientY } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ScaledSliderSidebar } from "./ScaledSliderSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { calcGaugeSeverity } from "../calcGaugeNumber";
import { canWriteNow } from "../canWriteNow";
import { findStepStart } from "../findStepStart";
import { ScaledSliderRule } from "./ScaledSliderRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { parseCSSAngle } from "../../../common/GlobalMethods";
import { Scale } from "../../helperWidgets/SharedElements/Scale";
import { placeStepSettings, StepSettings, type_StepSettingsInput } from "../../helperWidgets/SharedElements/StepSettings";
import { HoldRepeat } from "../../global/HoldRepeat";
import { calcScaleFraction, undoRotationOfMovement } from "../../global/PlotHelpers";
import { defaultScaledSliderTdl, type_ScaledSlider_tdl } from "../../../common/types/type_widget_tdl";

export class ScaledSlider extends BaseWidget {
    showSettings: boolean = false;
    readonly mouseDownDelay: number = 1000; // ms

    // repeats the step while an arrow key or the mouse button is held on the slider
    private readonly _holdRepeat = new HoldRepeat(this.mouseDownDelay, () => canWriteNow(this));
    // the arrow key that is held
    private _heldKey: string | undefined = undefined;

    // The value under the block while it is dragged, and for a moment after the release until the PV follows.
    // It is undefined when the block shows the PV.
    private _dragValue: number | undefined = undefined;
    // newest value of the drag that is not written yet
    private _pendingDragValue: number | undefined = undefined;
    private _dragThrottleTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    private _dragReleaseTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    // the scale at the beginning of the drag, defined only while the block is dragged
    private _dragScale: string | undefined = undefined;
    // the mouse did not only click the block
    private _isBlockMoved: boolean = false;
    // removes the window listeners of the drag, defined only while the block is dragged
    private _removeDragListeners: (() => void) | undefined = undefined;

    _rules: BaseWidgetRules;

    constructor(widgetTdl: type_ScaledSlider_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._rules = new BaseWidgetRules(this, widgetTdl, ScaledSliderRule);
    }

    jobsAsEditingModeBegins() {
        super.jobsAsEditingModeBegins();
        this.showSettings = false;
    }

    /** The PV may come back with another value and other limits, so a held key and the way of the mouse mean nothing any more. */
    handleChannelDisconnected() {
        if (!this._hasFirstChannelValue()) {
            this.stopRepeat();
            this.stopDrag();
        }
    }

    handleWriteProblem() {
        this.stopRepeat();
        this.stopDrag();
        // the block shows the PV again
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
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
                {/* the settings are above the other widgets */}
                <div style={{ ...this.getElementBodyRawStyle(), ...(this.showSettings ? { zIndex: 1 } : {}) }}>
                    <this._ElementAreaRaw></this._ElementAreaRaw>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const whiteSpace = this.getAllText().wrapWord ? "normal" : "pre";
        const justifyContent = this.getAllText().horizontalAlign;
        const alignItems = this.getAllText().verticalAlign;
        const fontFamily = this.getAllText().fontFamily;
        const fontSize = this.getAllText().fontSize;
        const fontStyle = this.getAllText().fontStyle;
        const outline = this._getElementAreaRawOutlineStyle(calcGaugeSeverity(this));
        const position = "relative";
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
                    fontFamily: fontFamily,
                    fontSize: fontSize,
                    fontStyle: fontStyle,
                    outline: outline,
                    position: position,
                    backgroundColor: backgroundColor,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementScaledSlider></this._ElementScaledSlider>
                {this.showSettings ? <this._ElementSettings></this._ElementSettings> : null}
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    _ElementScaledSlider = () => {
        const appearance = this.getAllText()["appearance"];
        if (appearance === "contemporary") {
            return <this._ElementScaledSliderContemporary></this._ElementScaledSliderContemporary>
        } else {
            return <this._ElementScaledSliderTraditional></this._ElementScaledSliderTraditional>
        }
    }

    _ElementScaledSliderTraditional = () => {
        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    position: "absolute",
                    top: 0,
                    left: 0,
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    flexShrink: "0",
                    color: this._getElementAreaRawTextStyle(),
                }}
            >
                <this._ElementValue></this._ElementValue>
                <this._ElementScale position={"top"}></this._ElementScale>
                <this._ElementSliderTraditional></this._ElementSliderTraditional>
            </div>
        );
    };

    _ElementScaledSliderContemporary = () => {
        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    position: "absolute",
                    top: 0,
                    left: 0,
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    flexShrink: "0",
                    opacity: this.getAllText()["invisibleInOperation"] === true && !g_widgets1.isEditing() ? 0 : 1,
                    color: this._getElementAreaRawTextStyle(),
                }}
            >
                {this.getAllText()["showPvValue"] === true ? <this._ElementValue></this._ElementValue> : null}
                <this._ElementSliderContemporary></this._ElementSliderContemporary>
                {this.getAllText()["showLabels"] === true ? <this._ElementScale position={"bottom"}></this._ElementScale> : null}
            </div>
        );
    };

    /**
     * Displays the current channel (PV) value and step size in a horizontal row.
     * 
     * Layout: [step=<stepSize>]  ............  [<pvValue>]
     * 
     * - Left side: step size (e.g. "step=0.1"), indicating how much each click changes the value
     * - Right side: formatted PV value with optional unit (e.g. "3.14 mm")
     * - Hidden if showPvValue is false
     * - Uses flexShrink: 0 to maintain its height regardless of container sizing
     * - Text color follows the alarm-aware color from the channel
     */
    _ElementValue = () => {
        const allText = this.getAllText();
        const showPvValue = allText["showPvValue"];

        if (showPvValue === false) {
            return null;
        }

        const color = this._getElementAreaRawTextStyle();
        const showUnit = allText["showUnit"];
        const pvValue = this.getFormattedChannelValue(showUnit);
        return (
            // container
            <div
                style={{
                    width: "100%",
                    paddingTop: 2,
                    paddingBottom: 2,
                    position: "relative",
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    // between the step size and a long value
                    columnGap: 5,
                    flexShrink: 0, // do not shrink
                    boxSizing: "border-box",
                    color: color,
                }}
            >
                {/* step size */}
                <div>
                    {`step=${this.getAllText()["stepSize"]}`}
                </div>
                {/* pv value */}
                <div>
                    {pvValue}
                </div>
            </div>
        );
    };

    _ElementScale = ({ position }: { position: "top" | "bottom" }) => {
        const scaleParam = this.calcScaleParam();
        return (
            // as long as the way of the center of the block
            <div style={{ display: "flex", width: scaleParam["length"] }}>
                <Scale
                    min={scaleParam["min"]}
                    max={scaleParam["max"]}
                    numIntervals={scaleParam["numIntervals"]}
                    position={position}
                    show={scaleParam["showLabels"]}
                    length={scaleParam["length"]}
                    scale={scaleParam["scale"]}
                    color={scaleParam["color"]}
                    fontSize={scaleParam["fontSize"]}
                    labelOverhang={this.getBlockWidth() / 2}
                    compact={scaleParam["compact"]}
                    showTicks={true}
                    showLabels={true}
                    showAxis={false}
                ></Scale>
            </div>
        )
    };

    _ElementSliderContemporary = () => {
        const sliderRef = React.useRef<HTMLDivElement>(null);
        const blockRef = React.useRef<HTMLDivElement>(null);
        const blockSize = this.getBlockWidth();
        // the block does not change its color while it is dragged
        const blockColor = "rgba(255, 255, 255 ,1)";
        this._useBlock(blockRef, blockSize);

        return (
            <div
                ref={sliderRef}
                tabIndex={0}
                style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    alignItems: "center",
                    width: "100%",
                    height: blockSize,
                    position: "relative",
                    overflow: "visible",
                    flexShrink: "0",
                }}
                onKeyDown={(event) => {
                    this.handleKeyDown(event);
                }}
                onKeyUp={(event) => {
                    this.handleKeyUp(event);
                }}
                onMouseDown={(event) => {
                    this.handleMouseDown(event, blockRef);
                }}
                onMouseUp={this.stopRepeat}
                // the key up event does not arrive any more
                onBlur={this.stopRepeat}
                // focus the element so that we can use keyboard event
                onMouseEnter={(event) => {
                    this.handleMouseEnter(event, sliderRef);
                }}
                onMouseLeave={(event) => {
                    this.handleMouseLeave(event, sliderRef, "none");
                }}
            >
                {/* slider bar */}
                <div
                    style={{
                        width: "100%",
                        height: blockSize / 3,
                        backgroundColor: this._getElementAreaRawFillStyle(),
                        borderRadius: blockSize / 2,
                    }}
                ></div>
                {/* slider bar -- value highlight region, it shows the channel value also during a drag */}
                <div
                    style={{
                        position: "absolute",
                        top: blockSize / 3,
                        left: 0,
                        width: this.calcSliderBlockPosition(blockSize, this._getChannelValue(true)) + blockSize / 2,
                        height: blockSize / 3,
                        backgroundColor: this._getElementAreaRawFillStyle(),
                        borderRadius: blockSize / 2,
                        border: "solid 0px black",
                    }}
                ></div>
                {/* slider block */}
                <div
                    ref={blockRef}
                    onMouseDown={(event) => {
                        this.handleMouseDownOnBlock(event, blockRef, blockColor, blockSize, blockColor);
                    }}
                    style={{
                        // "left" is set by _useBlock()
                        position: "absolute",
                        top: 0,
                        width: blockSize,
                        height: blockSize,
                        backgroundColor: "white",
                        borderRadius: blockSize / 2,
                        border: "solid 0px rgba(0,0,0,1)",
                        boxShadow: "0px 0px 5px 1px black",
                    }}
                ></div>
            </div>
        );
    };

    _ElementSliderTraditional = () => {
        const shadowWidth = 2;
        const blockWidth = this.getBlockWidth();
        const width = this.getAllStyle()["width"] - 2 * shadowWidth;

        const sliderRef = React.useRef<HTMLDivElement>(null);
        const blockRef = React.useRef<HTMLDivElement>(null);
        const blockColor = "rgba(200, 200, 200, 1)";
        const blockHighlightColor = "rgba(215, 215, 215, 1)";
        this._useBlock(blockRef, blockWidth);

        const threeDStyleBar = this.atRegularAngle() ? this.get3dButtonStyle(true) as any : this.get3dButtonStyle(false) as any;
        delete threeDStyleBar.width;
        delete threeDStyleBar.height;

        const threeDStyleBlock = this.atRegularAngle() ? this.get3dButtonStyle(false) as any : this.get3dButtonStyle(true) as any;
        delete threeDStyleBlock.width;
        delete threeDStyleBlock.height;

        const outline = "solid 1px rgba(100, 100, 250, 0.5)";

        return (
            <div
                ref={sliderRef}
                // for key down
                tabIndex={0}
                style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    alignItems: "center",
                    ...threeDStyleBar,
                    width: width,
                    outline: outline,
                    position: "relative",
                    overflow: "visible",
                    flexGrow: 1,
                    flexShrink: 1,
                    flexBasis: 0,
                    boxSizing: "border-box",
                }}
                onKeyDown={(event) => {
                    this.handleKeyDown(event);
                }}
                onKeyUp={(event) => {
                    this.handleKeyUp(event);
                }}
                onMouseDown={(event) => {
                    this.handleMouseDown(event, blockRef);
                }}
                onMouseUp={this.stopRepeat}
                // the key up event does not arrive any more
                onBlur={this.stopRepeat}
                // focus the element so that we can use keyboard event
                onMouseEnter={(event) => {
                    this.handleMouseEnter(event, sliderRef);
                }}
                onMouseLeave={(event) => {
                    this.handleMouseLeave(event, sliderRef, outline);
                }}
            >
                {/* slider bar */}
                <div
                    style={{
                        width: "100%",
                        height: "100%",
                        backgroundColor: this._getElementAreaRawFillStyle(),
                    }}
                ></div>
                {/* slider block */}
                <div
                    ref={blockRef}
                    onMouseDown={(event) => {
                        this.handleMouseDownOnBlock(event, blockRef, blockHighlightColor, blockWidth, blockColor);
                    }}
                    style={{
                        // "left" is set by _useBlock()
                        position: "absolute",
                        top: 0,
                        // the bar has a frame and is narrower than the widget
                        width: blockWidth - 4 * shadowWidth,
                        height: "100%",
                        boxSizing: 'border-box',
                        backgroundColor: blockColor,
                        ...threeDStyleBlock,
                    }}
                ></div>
            </div>
        );
    };

    /**
     * Keep the block at its position, and stop everything that writes to the PV when the slider disappears
     */
    _useBlock = (blockRef: React.RefObject<HTMLDivElement | null>, blockWidth: number) => {
        // A drag moves the block without React, and React skips a style that is the same as in its last
        // rendering. So the position is not left to React, but set here after each rendering.
        React.useLayoutEffect(() => {
            this.placeBlock(blockRef, blockWidth);
        });
        React.useEffect(() => {
            return () => {
                this.stopRepeat();
                this.stopDrag();
            };
        }, []);
    };

    _ElementSettings = () => {
        const channelValue = this._getChannelValue(true);
        return (
            <StepSettings
                value={typeof channelValue === "number" && Number.isFinite(channelValue) ? channelValue : undefined}
                stepSize={this.getAllText()["stepSize"]}
                style={{ ...placeStepSettings(this.getAllStyle(), "left"), fontSize: defaultFontSize }}
                onOk={this.applySettings}
                onCancel={this.closeSettings}
            />
        );
    };

    // ------------------------------- geometry -------------------------------

    /**
     * Width of the block, with the frame of the bar on both sides of it. When the value is at a limit, the center of
     * the block is half of it away from the end of the widget.
     */
    getBlockWidth = (): number => {
        return this.getAllText()["appearance"] === "contemporary" ? 14 : 24;
    };

    /**
     * Move the block to the position of the present value
     */
    placeBlock = (blockRef: React.RefObject<HTMLDivElement | null>, blockWidth: number) => {
        if (blockRef.current !== null) {
            blockRef.current.style.left = `${this.calcSliderBlockPosition(blockWidth)}px`;
        }
    };

    /**
     * Calculate slider block position in unit of pixel, used in CSS left.
     */
    calcSliderBlockPosition = (sliderBlockSize: number, value: unknown = this._dragValue ?? this._getChannelValue(true)): number => {
        const width = this.getAllStyle()["width"];
        if (g_widgets1.isEditing()) {
            return width * 0.33;
        }

        if (typeof value !== "number") {
            return 0;
        }
        const [minPvValue, maxPvValue] = this.calcPvLimits();
        return calcScaleFraction(value, minPvValue, maxPvValue) * (width - sliderBlockSize);
    };

    /**
     * The value itself, or the limit next to it if it is outside of the scale. The limits may be reversed.
     */
    clampToScale = (value: number): number => {
        const limits = this.calcPvLimits();
        return Math.min(Math.max(value, Math.min(...limits)), Math.max(...limits));
    };

    /**
     * calculate which direction the value should go when mouse is down
     *
     * @param clientX position of the mouse in the visible part of the window, without the scroll offset
     */
    calcMotionDirection = (clientX: number, clientY: number, blockRef: React.RefObject<HTMLDivElement | null>): "positive" | "negative" | "nomove" => {
        if (blockRef.current === null) {
            return "positive";
        }
        const rect = blockRef.current.getBoundingClientRect();
        const blockCenterX = rect.left + rect.width / 2;
        const blockCenterY = rect.top + rect.height / 2;
        const dx = clientX - blockCenterX;
        const dy = clientY - blockCenterY;
        // the size along the slider, the rectangle above is larger when the slider is rotated
        const blockWidth = blockRef.current.offsetWidth;

        const [x1] = undoRotationOfMovement(dx, dy, this.getAllStyle()["transform"]);

        if (x1 > blockWidth / 2) {
            return "positive";
        } else if (x1 < (-1 * blockWidth) / 2) {
            return "negative";
        } else {
            return "nomove";
        }
    };

    atRegularAngle = () => {
        const angle = parseCSSAngle(this.getAllStyle()["transform"]);
        if (angle >= 135 && angle < 135 + 180) {
            return false;
        } else {
            return true;
        }
    }

    /**
     * calculate the parameters for <Scale />
     */
    calcScaleParam = () => {
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const [min, max] = this.calcPvLimits();
        const numTickIntervals = allText["numTickIntervals"];
        const showLabels = allText["showLabels"];
        const length = Math.max(allStyle["width"] - this.getBlockWidth(), 0);
        const scale = "Linear" as "Linear" | "Log10";
        const color = this._getElementAreaRawTextStyle();
        const compact = allText["compactScale"];
        return {
            min: min,
            max: max,
            numIntervals: numTickIntervals,
            showLabels: showLabels,
            length: length,
            scale: scale,
            color: color,
            fontSize: allStyle["fontSize"],
            compact: compact,
        }
    }

    // ------------------------ change the PV by steps ------------------------

    /**
     * Change the PV by one step, but not beyond the end of the scale.
     *
     * When the PV is already outside of the scale, it can only move towards the scale. A repeated step ends when there
     * is nothing left to change.
     *
     * @param direction "positive" moves the block to the right, where the smaller values are if the limits are reversed
     */
    changeChannelValue = (direction: "positive" | "negative", isRepeat: boolean = false) => {
        const currentValue = this._getChannelValue();
        const stepSize = this.getAllText()["stepSize"];
        if (typeof currentValue !== "number" || typeof stepSize !== "number") {
            // a held key or button must not go on by itself when a lost PV comes back
            this.stopRepeat();
            return;
        }
        const channelName = this.getChannelNames()[0];
        const start = findStepStart(channelName, currentValue, isRepeat);
        if (start === undefined) {
            return;
        }
        const limits = this.calcPvLimits();
        const step = (direction === "positive") === (limits[0] <= limits[1]) ? stepSize : -stepSize;
        const targetValue = step > 0
            ? Math.min(start + step, Math.max(...limits))
            : Math.max(start + step, Math.min(...limits));
        // the comparison is false if anything is not a number or if the step size is 0
        const isStep = step > 0 ? targetValue > start : step < 0 && targetValue < start;
        if (!isStep || !Number.isFinite(targetValue)) {
            this.stopRepeat();
            return;
        }
        this.putChannelValue(channelName, targetValue);
    };

    /**
     * End the repeated steps of a held key or mouse button
     */
    stopRepeat = () => {
        this._heldKey = undefined;
        this._holdRepeat.stop();
    };

    /**
     * Handle arrow key press with custom repeat timing.
     * 
     * Ignores the browser's built-in key auto-repeat. Instead, on the first
     * keydown, changes the value immediately, then after an initial delay
     * (mouseDownDelay), repeats at a faster rate (mouseDownDelay / 4) — same
     * timing as handleMouseDown.
     *
     * When a second arrow key goes down before the first is released, the second one takes over.
     */
    handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        // ignore browser auto-repeat, we handle our own
        if (event.repeat || !canWriteNow(this)) {
            return;
        }

        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
            return;
        }
        const direction = event.key === "ArrowRight" ? "positive" : "negative";
        this._heldKey = event.key;
        this._holdRepeat.start((isRepeat) => this.changeChannelValue(direction, isRepeat));
    }

    handleKeyUp = (event: React.KeyboardEvent<HTMLDivElement>) => {
        // the other arrow key may have taken over
        if (event.key === this._heldKey) {
            this.stopRepeat();
        }
    }

    handleMouseDown = (event: React.MouseEvent<HTMLDivElement>, blockRef: React.RefObject<HTMLDivElement | null>) => {
        event.preventDefault();
        if (event.button !== 0 || !canWriteNow(this)) {
            return;
        }

        const direction = this.calcMotionDirection(event.clientX, event.clientY, blockRef);
        if (direction === "nomove") {
            return;
        }
        this._heldKey = undefined;
        this._holdRepeat.start((isRepeat) => this.changeChannelValue(direction, isRepeat));
    };

    /**
     * Handle mouse entering the slider area.
     * 
     * Focuses the slider element so that it can receive keyboard events
     * (ArrowRight/ArrowLeft). Also applies a thick outline via 
     * hanldeMouseEnterWriteWidget() to visually indicate the slider is active.
     * 
     * Does nothing in editing mode (when the display is being designed).
     */
    handleMouseEnter = (event: React.MouseEvent<HTMLDivElement>, sliderRef: React.RefObject<HTMLDivElement | null>) => {
        event.preventDefault();

        if (g_widgets1.isEditing()) {
            return;
        }

        if (sliderRef.current === null) {
            return;
        }

        // focus the element for key events
        sliderRef.current.focus();
        // outline: thick light grey
        this.hanldeMouseEnterWriteWidget(event, sliderRef)

    }

    /**
     * Handle mouse leaving the slider area. Cleans up all active state:
     * 
     * (1) Stop the repeat of a held mouse button or key
     * 
     * (2) Blur the slider element so it no longer receives keyboard events
     * 
     * (3) Remove the thick active outline via handleMouseLeaveWriteWidget()
     * 
     * (4) Restore the default outline (e.g. thin 3D outline for traditional
     *     appearance, or "none" for contemporary)
     */
    handleMouseLeave = (event: React.MouseEvent<HTMLDivElement>, sliderRef: React.RefObject<HTMLDivElement | null>, outline: string) => {
        // (1)
        this.stopRepeat();
        if (sliderRef.current === null) {
            return;
        }
        // (2)
        sliderRef.current.blur();
        // (3)
        this.handleMouseLeaveWriteWidget(event, sliderRef);
        // (4)
        sliderRef.current.style["outline"] = outline;
    }

    // ---------------------------- drag the block ----------------------------

    /**
     * Start dragging the slider block.
     * 
     * During the drag the block shows `_dragValue` instead of the channel value, because the readback lags behind.
     * Channel value puts are throttled to `mouseDownDelay / 4` interval.
     */
    handleMouseDownOnBlock = (event: React.MouseEvent<HTMLDivElement>, blockRef: React.RefObject<HTMLDivElement | null>, blockHighlightColor: string, blockWidth: number, blockColor: string) => {
        // in editing mode the block is like any other part of the widget: it selects and moves the widget
        if (event.button !== 0 || !canWriteNow(this)) {
            return;
        }

        // do not propagate up
        event.stopPropagation();

        // shortly after another drag the PV may not have answered yet
        const isWaiting = g_widgets1.getChannelsManager().getWrittenWord(this.getChannelNames()[0]) !== undefined;
        const channelValue = (isWaiting ? this._dragValue : undefined) ?? this._getChannelValue(true);
        if (typeof channelValue !== "number" || !Number.isFinite(channelValue)) {
            return;
        }
        // the block of a value outside of the scale is at the end of it, and it is dragged from there
        const channelValue0 = this.clampToScale(channelValue);
        this.stopDrag();
        this._dragValue = channelValue0;
        this._dragScale = this.describeScale();
        this.placeBlock(blockRef, blockWidth);

        const clientX0 = getMouseEventClientX(event);
        const clientY0 = getMouseEventClientY(event);

        // block color
        if (blockRef.current !== null) {
            blockRef.current.style["backgroundColor"] = blockHighlightColor;
        }

        const handleMouseUp = () => {
            this.handleMouseUpOnSlider(blockRef, blockWidth);
        };
        const cancelDrag = () => {
            this.stopDrag();
            this.placeBlock(blockRef, blockWidth);
        };
        const handleMouseMove = (event: MouseEvent) => {
            if (this.isDragOver()) {
                cancelDrag();
                return;
            }
            if ((event.buttons & 1) === 0) {
                // the button was released where this window could not see it
                handleMouseUp();
                return;
            }
            this.handleMouseMoveOnSlider(event, clientX0, clientY0, channelValue0, blockWidth, blockRef);
        };

        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);
        // another window takes the focus, the release of the button may not be seen
        window.addEventListener("blur", cancelDrag);
        this._removeDragListeners = () => {
            window.removeEventListener("mousemove", handleMouseMove);
            window.removeEventListener("mouseup", handleMouseUp);
            window.removeEventListener("blur", cancelDrag);
            if (blockRef.current !== null) {
                blockRef.current.style["backgroundColor"] = blockColor;
            }
        };
    }

    /** What a way of the mouse means, a rule can change the size and the angle of the slider. */
    private describeScale = (): string => {
        const { width, transform } = this.getAllStyle();
        return [...this.calcPvLimits(), width, transform].join(" ");
    }

    /**
     * Whether the block must not be dragged further: the values that follow from the way of the mouse are wrong now, or the
     * PV cannot be written. It must not get later what was collected in the meantime.
     */
    private isDragOver = (): boolean => {
        return this._dragScale !== undefined && (this._dragScale !== this.describeScale() || !canWriteNow(this));
    }

    /**
     * Handle mouse drag on the slider block.
     * 
     * (1) Calculates the new channel value from mouse displacement.
     * (2) Moves the block position immediately via direct DOM manipulation for instant visual feedback.
     * (3) Throttles `channel.put()` calls to `mouseDownDelay / 4` interval
     *     to avoid overwhelming the channel with too many writes.
     */
    handleMouseMoveOnSlider = (event: MouseEvent, clientX0: number, clientY0: number, channelValue0: number, blockSize: number, blockRef: React.RefObject<HTMLDivElement | null>) => {

        const clientX = getMouseEventClientX(event);
        const clientY = getMouseEventClientY(event);
        const dX0 = clientX - clientX0;
        const dY0 = clientY - clientY0;

        // Without the last digits: the cosine of 90 degrees is not exactly 0, and an integer PV cuts 19.999999999999996 to 19.
        const dX = Math.round(undoRotationOfMovement(dX0, dY0, this.getAllStyle()["transform"])[0] * 1e6) / 1e6;

        // (1) the limits may be reversed
        const [minChannelValue, maxChannelValue] = this.calcPvLimits();
        const fullSize = this.getAllStyle()["width"] - blockSize;
        if (fullSize <= 0) {
            // the block fills the slider
            return;
        }
        const scaleSize = maxChannelValue - minChannelValue;
        const product = dX * scaleSize;
        // the product of a very large scale can be too large for a number
        const dChannelValue = Number.isFinite(product) ? product / fullSize : (dX / fullSize) * scaleSize;
        if (!Number.isFinite(dChannelValue)) {
            return;
        }
        if (dChannelValue === 0 && this._dragValue === channelValue0) {
            // the mouse did not move yet
            return;
        }
        const newChannelValue = this.clampToScale(channelValue0 + dChannelValue);
        // at a limit the value stays the same while the mouse goes on
        if (!Number.isFinite(newChannelValue) || newChannelValue === this._dragValue) {
            return;
        }

        // (2)
        this._dragValue = newChannelValue;
        this._isBlockMoved = true;
        this.placeBlock(blockRef, blockSize);

        // (3)
        this._pendingDragValue = newChannelValue;
        if (this._dragThrottleTimer === undefined) {
            this.putPendingDragValue();
        }
    };

    /**
     * Finish dragging the slider block.
     * 
     * Puts the final pending value (if any). The block stays where it was dropped for a moment, so that it does not
     * jump back while the PV follows. Then it shows the channel value, which is another one if the
     * PV refused or limited the dropped value.
     */
    handleMouseUpOnSlider = (blockRef: React.RefObject<HTMLDivElement | null>, blockWidth: number) => {
        if (!this._isBlockMoved || this.isDragOver()) {
            this.stopDrag();
            this.placeBlock(blockRef, blockWidth);
            return;
        }
        const droppedValue = this._dragValue;
        // put the final pending value
        if (this._pendingDragValue !== undefined) {
            this.putDragValue(this._pendingDragValue);
        }
        if (this._dragScale === undefined) {
            // see handleWriteProblem()
            return;
        }
        this.stopDrag();
        this._dragValue = droppedValue;
        this._dragReleaseTimer = setTimeout(() => {
            this.stopDrag();
            this.placeBlock(blockRef, blockWidth);
        }, this.mouseDownDelay / 2);
    };

    /**
     * End the drag without writing anything. The block shows the channel value again when it is placed next time.
     */
    stopDrag = () => {
        this._removeDragListeners?.();
        this._removeDragListeners = undefined;
        clearTimeout(this._dragThrottleTimer);
        this._dragThrottleTimer = undefined;
        clearTimeout(this._dragReleaseTimer);
        this._dragReleaseTimer = undefined;
        this._pendingDragValue = undefined;
        this._dragValue = undefined;
        this._dragScale = undefined;
        this._isBlockMoved = false;
    };

    /**
     * Put the newest value of the drag, and look for a newer one after the throttle interval
     */
    private putPendingDragValue = () => {
        const value = this._pendingDragValue;
        this._pendingDragValue = undefined;
        if (value === undefined || this.isDragOver()) {
            this._dragThrottleTimer = undefined;
            return;
        }
        this._dragThrottleTimer = setTimeout(this.putPendingDragValue, this.mouseDownDelay / 4);
        this.putDragValue(value);
    };

    /**
     * Put a channel value during drag
     */
    putDragValue = (value: number) => {
        if (canWriteNow(this)) {
            this.putChannelValue(this.getChannelNames()[0], value);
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
            this.putChannelValue(this.getChannelNames()[0], value);
        }
        if (stepSize !== undefined) {
            this.getText()["stepSize"] = stepSize;
        }
        this.closeSettings();
    };

    // --------------------------------- tdl ---------------------------------

    static generateDefaultTdl = (): type_ScaledSlider_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultScaledSliderTdl.type);
        return structuredClone({
            ...defaultScaledSliderTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = ScaledSlider.generateDefaultTdl;

    // ------------------------------- sidebar -------------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ScaledSliderSidebar(this);
        }
    };
}
