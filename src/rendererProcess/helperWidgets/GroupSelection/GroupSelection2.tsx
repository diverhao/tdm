import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { GroupSelectionSidebar2 } from "./GroupSelectionSidebar2";
import { g_flushWidgets } from "../Root/Root";
import { BaseWidget } from "../../widgets/BaseWidget/BaseWidget";
import { Log } from "../../../common/Log";
import { parseCSSAngle } from "../../../common/GlobalMethods";
import type { type_resizer_name } from "../../widgets/BaseWidget/resizerStyles";
import { type_GroupSelection2_tdl } from "../../../common/types/type_widget_tdl";

/** Which edges a resizer moves: -1 is the left or top edge, 1 is the right or bottom edge, 0 is none. */
const resizeDirections: Record<type_resizer_name, { x: -1 | 0 | 1; y: -1 | 0 | 1 }> = {
    A: { x: -1, y: -1 },
    B: { x: 0, y: -1 },
    C: { x: 1, y: -1 },
    D: { x: 1, y: 0 },
    E: { x: 1, y: 1 },
    F: { x: 0, y: 1 },
    G: { x: -1, y: 1 },
    H: { x: -1, y: 0 },
};

/**
 * Represents the selected widgets. These widgets are grouped inside this virtual widget. <br>
 * A widget must be a BaseWidget to be selected. <br>
 * Whenever a widget is selected, it is moved to this group. The entry value in g_widgets1._widgets is set to null. <br>
 * This widget is always the last entry in g_widgets1._widgets. In this way, the selected widgets are on top of others. <br>
 * This widget is not in JSON object of the display window.
 */
export class GroupSelection2 {
    private _widgetKey: string;

    // style for this widget, not about the virtual widget
    private _style: Record<string, any>;
    private _sidebar: GroupSelectionSidebar2;

    // any selected widgets are placed in this map, their values in g_widgets1 are set to null
    private _widgets: Map<string, BaseWidget> = new Map();

    // virtual dimensions saved before we resize
    // they are used in this.resize(), changed in this.reset() and this.saveInitValues()
    private _left0: number = 10000;
    private _top0: number = 10000;
    private _right0: number = -10000;
    private _bottom0: number = -10000;
    private _width0: number = -10000;
    private _height0: number = -10000;
    private _cursorX0: number = -10000;
    private _cursorY0: number = -10000;
    private _membersLeft0: Record<string, number> = {};
    private _membersTop0: Record<string, number> = {};
    private _membersWidth0: Record<string, number> = {};
    private _membersHeight0: Record<string, number> = {};

    // the absolute boundaries for all widgets current shown
    public _leftShown: number = 10000;
    public _topShown: number = 10000;
    public _widthShown: number = -10000;
    public _heightShown: number = -10000;

    // the edge of another widget to which this group snaps, undefined when there is none nearby
    private _snapTop: number | undefined;
    private _snapLeft: number | undefined;
    private _snapRight: number | undefined;
    private _snapBottom: number | undefined;

    // the "implicit" group top and left when we use the grid move
    private _leftImplicitShown = 0;
    private _topImplicitShown = 0;
    // the part of the cursor movement that is not applied yet, because the group snaps to something
    private _moveTotalX = 0;
    private _moveTotalY = 0;

    constructor(widgetTdl: Record<string, any>) {
        this._widgetKey = widgetTdl.widgetKey;
        //todo: combine with default style
        this._style = structuredClone(widgetTdl.style);
        this._sidebar = new GroupSelectionSidebar2(this);
    }

    // --------------------- geometric operations -----------------------------
    /**
     * Move a widget from g_widgets1._widgets to GroupSelection2._widgets <br>
     * The value in map g_widgets1._widgets becomes null <br>
     * A new entry is created for this widget in map GroupSelection2._widgets
     * @param {string} widgetKey The widget key of this widget
     * @throws {Error<string>} when the widget is not a BaseWidget object
     */
    migrateWidget = (widgetKey: string) => {
        const widget = g_widgets1.getWidget(widgetKey);
        if (widget === null || widget === undefined) {
            return;
        }
        if (widget instanceof BaseWidget) {
            this.applyMove();
            this.getWidgets().set(widgetKey, widget);
            g_widgets1.getBaseWidgets().set(widgetKey, undefined);
        } else {
            const errMsg = `${widget.getWidgetKey()} should not be selected.`;
            throw new Error(errMsg);
        }
    };

    /**
     * Move a widget from GroupSelection2._widget to g_widgets1._widgets, as opposed to migrateWidget() <br>
     * The corresponding entry in GroupSelection2._widget is removed <br>
     * The original value in g_widgets1._widgets is null
     * @param {string} widgetKey The widget key of this widget
     */
    migrateWidgetBack = (widgetKey: string) => {
        const widget = this.getWidgets().get(widgetKey);
        if (widget === undefined) {
            return;
        }
        g_widgets1.getBaseWidgets().set(widgetKey, widget);
        this.getWidgets().delete(widgetKey);
    };

    /**
     * Give the movement of this group to its widgets, when the mouse button goes up or when a key selects one more widget
     * before: that one stays where it is. A widget that is deselected before goes back to its old place, so the Esc key
     * cancels a movement.
     */
    applyMove = () => {
        const { left, top } = this.getStyle();
        if (left === 0 && top === 0) {
            return;
        }
        this.getStyle().left = 0;
        this.getStyle().top = 0;
        this.getWidgets().forEach(widget => widget.move(left, top, false));
    };

    getWidgetKeys = () => {
        return [...this.getWidgets().keys()];
    }

    /**
     * The selected widgets from the back to the front. The map has them in the order in which they were selected, where a
     * Group can come after the widgets that are inside of it and would cover them.
     */
    getWidgetsInDisplayOrder = (): BaseWidget[] => {
        // a selected widget keeps its place among the others
        return [...g_widgets1.getBaseWidgets().keys()].flatMap(widgetKey => this.getWidget(widgetKey) ?? []);
    };

    // move the widget, the widgets inside of it are moved together
    // (1) update style
    // (2) add this widget to  forceUpdate
    // (3) flush
    move = (dx: number, dy: number, flush: boolean) => {
        // (1)
        if (dx === 0 && dy === 0) {
            return;
        }

        // snap to grid line or closest widget, but not in a very large display
        if (g_widgets1.getBaseWidgets().size <= 1000) {
            const canvas = g_widgets1.getCanvasWidget();
            const xGridSize = canvas.getXGridSize();
            const yGridSize = canvas.getYGridSize();
            this._moveTotalX += dx;
            this._moveTotalY += dy;

            const { left, top } = this._calcBounds();
            this._leftImplicitShown = left + this.getStyle().left;
            this._topImplicitShown = top + this.getStyle().top;
            this.calcSnapLines(xGridSize <= 1.5, yGridSize <= 1.5);

            dx = this._calcSnappedMove(this._leftImplicitShown, this._moveTotalX, this._widthShown, xGridSize, this._snapLeft, this._snapRight);
            dy = this._calcSnappedMove(this._topImplicitShown, this._moveTotalY, this._heightShown, yGridSize, this._snapTop, this._snapBottom);
            this._moveTotalX -= dx;
            this._moveTotalY -= dy;
        }

        this.getStyle().left += dx;
        this.getStyle().top += dy;

        // (2)
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        // (3)
        if (flush) {
            g_flushWidgets();
        }
    };

    /** The distance to move in one direction: to the next grid line, to the edge of another widget, or with the cursor. */
    private _calcSnappedMove = (position: number, moveTotal: number, size: number, gridSize: number, snapStart: number | undefined, snapEnd: number | undefined): number => {
        if (gridSize > 1.5) {
            return Math.round((position + moveTotal) / gridSize) * gridSize - position;
        }
        if (snapStart !== undefined) {
            return snapStart - position;
        }
        if (snapEnd !== undefined) {
            return snapEnd - size - position;
        }
        return moveTotal;
    };

    /**
     * Find the nearest widget edges in the snap distance, at most one for each direction.
     *
     * @param snapX Find a vertical edge. The grid is used instead when it is on.
     * @param snapY Find a horizontal edge. The grid is used instead when it is on.
     */
    private calcSnapLines = (snapX: boolean, snapY: boolean) => {
        this._snapLeft = undefined;
        this._snapRight = undefined;
        this._snapBottom = undefined;
        this._snapTop = undefined;

        if (!g_widgets1.isEditing() || this.getWidgets().size === 0) {
            return;
        }

        // do not snap
        const distance = g_widgets1.getCanvasWidget().getWidgetEdgeSnapSize();
        if (distance < 2 || distance > 50) {
            return;
        }

        const left = this._leftImplicitShown + this._moveTotalX;
        const top = this._topImplicitShown + this._moveTotalY;
        const right = left + this._widthShown;
        const bottom = top + this._heightShown;
        const nearest = (position: number, edge: number, found: number | undefined) => {
            const limit = found === undefined ? distance : Math.abs(position - found);
            return Math.abs(position - edge) < limit ? edge : found;
        };

        for (const widget of g_widgets1.getBaseWidgets().values()) {
            // a widget on a closed Group tab is not visible
            if (widget === undefined || widget.isHidden()) {
                continue;
            }
            const style = widget.getAllStyle();
            if (snapX) {
                this._snapLeft = nearest(left, style["left"], this._snapLeft);
                this._snapRight = nearest(right, style["left"] + style["width"], this._snapRight);
            }
            if (snapY) {
                this._snapTop = nearest(top, style["top"], this._snapTop);
                this._snapBottom = nearest(bottom, style["top"] + style["height"], this._snapBottom);
            }
        }

        // one line for each direction, the nearer one
        if (this._snapLeft !== undefined && this._snapRight !== undefined) {
            if (Math.abs(right - this._snapRight) < Math.abs(left - this._snapLeft)) {
                this._snapLeft = undefined;
            } else {
                this._snapRight = undefined;
            }
        }
        if (this._snapTop !== undefined && this._snapBottom !== undefined) {
            if (Math.abs(bottom - this._snapBottom) < Math.abs(top - this._snapTop)) {
                this._snapTop = undefined;
            } else {
                this._snapBottom = undefined;
            }
        }
    }

    /** The rectangle around the selected widgets, without the movement of this group. */
    private _calcBounds = () => {
        if (this.getWidgets().size === 0) {
            return { left: 0, top: 0, right: 0, bottom: 0 };
        }
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        for (const widget of this.getWidgets().values()) {
            const style = widget.getStyle();
            left = Math.min(left, style.left);
            top = Math.min(top, style.top);
            right = Math.max(right, style.left + style.width);
            bottom = Math.max(bottom, style.top + style.height);
        }
        return { left, top, right, bottom };
    };

    // (1) calculate
    //     (i) top, left, width and height of all containing widgets on the screen (not inside GroupSelection2)
    //     (ii) which widget's sidebar should be shown
    //     (iii) how many widgets inside this group
    // (2) update absolute boundaries of all widgets inside GroupSelection2
    calcSizes = () => {
        // (1)
        const { left, top, right, bottom } = this._calcBounds();

        // (2)
        // this is the only place to change this._xxxShown, they are the absolute boundaries of widgets
        // currently shown on the screen
        this._leftShown = left + this.getStyle().left;
        this._topShown = top + this.getStyle().top;
        this._widthShown = right - left;
        this._heightShown = bottom - top;

        return {
            // which widget's sidebar should be displayed
            widgetKey: this.getWidgets().size === 0 ? "Canvas" : this.getWidgets().size === 1 ? [...this.getWidgets().keys()][0] : "GroupSelection2",
            count: this.getWidgets().size,
            left: this._leftShown,
            top: this._topShown,
            width: this._widthShown,
            height: this._heightShown,
        };
    };

    /**
     * Set the display sidebar <br>
     * If no widget is selected, show Canvas sidebar <br>
     * If one widget is selected, show this widget's sidebar <br>
     * If multiple widgets are selected, show GroupSelection2 sidebar <br>
     * Procedures: <br>
     * (1) calculate sizes of all elements <br>
     * (2) set the sidebar depending on which widgets are selected <br>
     * (3) update sidebar <br>
     * (4) add this widget to g_widgets1.forceUpdateWidgets() <br>
     * (5) if the sidebar of another widget was shown, we must render this widget again to hide its sidebar <br>
     * (6) flush
     */
    calcAndSetSidebar = (doFlush: boolean) => {
        // (1)
        const result = this.calcSizes();
        // (2)
        const previousWidgetKey = g_widgets1.getWidgetsSidebar().getSidebarWidgetKey();
        g_widgets1.getWidgetsSidebar().setSidebarWidgetKey(result.widgetKey, false);
        // (3)
        if (result.count >= 1) {
            const widget = g_widgets1.getWidget2(result.widgetKey);
            if (widget instanceof BaseWidget || widget instanceof GroupSelection2) {
                const updateFromWidget = widget.getUpdateFromWidget();
                if (updateFromWidget) {
                    updateFromWidget(undefined, "left", result.left);
                    updateFromWidget(undefined, "top", result.top);
                    updateFromWidget(undefined, "width", result.width);
                    updateFromWidget(undefined, "height", result.height);
                }
            }
        }
        // (4)
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        // (5)
        if (previousWidgetKey !== result.widgetKey && g_widgets1.getBaseWidget(previousWidgetKey) !== undefined) {
            g_widgets1.addToForceUpdateWidgets(previousWidgetKey);
        }
        // (6)
        if (doFlush) {
            g_flushWidgets();
        }
    };

    // invoked when the mouse-down and mouse-up on widget or widget resizer
    // (1) move this widget back to (left, top) = (0, 0)
    // (2) reset virtual style values for resizing
    // (3) add this widget to forceUpdateWidgets
    // (4) flush
    reset = (flush: boolean) => {
        // (1)
        this.getStyle().top = 0;
        this.getStyle().left = 0;
        // (2)
        this._left0 = 10000;
        this._top0 = 10000;
        this._right0 = -10000;
        this._bottom0 = -10000;
        this._width0 = -10000;
        this._height0 = -10000;
        this._cursorX0 = -10000;
        this._cursorY0 = -10000;
        this._membersLeft0 = {};
        this._membersTop0 = {};
        this._membersWidth0 = {};
        this._membersHeight0 = {};
        // (3)
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());

        this._moveTotalX = 0;
        this._moveTotalY = 0;

        this._snapTop = undefined;
        this._snapBottom = undefined;
        this._snapLeft = undefined;
        this._snapRight = undefined;

        // (4)
        if (flush) {
            g_flushWidgets();
        }
    };

    saveInitValues = (cursorX: number, cursorY: number) => {
        for (const [widgetKey, widget] of this.getWidgets()) {
            const { left, top, width, height } = widget.getStyle();
            this._membersLeft0[widgetKey] = left;
            this._membersTop0[widgetKey] = top;
            this._membersWidth0[widgetKey] = width;
            this._membersHeight0[widgetKey] = height;
        }
        const { left, top, right, bottom } = this._calcBounds();
        this._left0 = left;
        this._top0 = top;
        this._right0 = right;
        this._bottom0 = bottom;
        this._width0 = this._right0 - this._left0;
        this._height0 = this._bottom0 - this._top0;
        this._cursorX0 = cursorX;
        this._cursorY0 = cursorY;
    };

    // (1) calculate the new left, top, width and height for all the widgets inside GroupSelection2,
    //     the saved boundaries before resizing are used
    // (2) set the new left, top, width and height in each selected widget,
    //     add the selected widgets to forceUpdateWidgets list, do not flush
    // (3) flush
    // The dragged edge snaps to the grid, a size that was typed in the sidebar does not.
    resize = (cursorX: number, cursorY: number, index: type_resizer_name, flush: boolean, snapToGrid: boolean = true) => {
        const widgets = this.getResizedWidgets();
        const angle = widgets.length === 1 ? parseCSSAngle(widgets[0].getStyle().transform) : 0;
        if (angle % 360 !== 0) {
            this._resizeRotatedWidget(widgets[0], angle, cursorX, cursorY, index);
        } else {
            this._resizeWidgets(widgets, cursorX, cursorY, index, snapToGrid);
        }
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        // (3)
        if (flush) {
            g_flushWidgets();
        }
    };

    /** The selected widgets that were there when the resizing began. A key can select or paste others before it ends. */
    getResizedWidgets = (): BaseWidget[] => {
        return [...this.getWidgets().values()].filter(widget => this._membersWidth0[widget.getWidgetKey()] !== undefined);
    };

    private _resizeWidgets = (widgets: BaseWidget[], cursorX: number, cursorY: number, index: type_resizer_name, snapToGrid: boolean) => {
        const canvas = g_widgets1.getCanvasWidget();
        const direction = resizeDirections[index];
        const shiftX = this._calcEdgeShift(cursorX, this._cursorX0, this._left0, this._right0, direction.x, snapToGrid ? canvas.getXGridSize() : 0);
        const shiftY = this._calcEdgeShift(cursorY, this._cursorY0, this._top0, this._bottom0, direction.y, snapToGrid ? canvas.getYGridSize() : 0);

        // (1)
        // a damaged group without a size cannot be scaled
        const ratioX = this._width0 > 0 ? 1 + (shiftX / this._width0) * direction.x : 1;
        const ratioY = this._height0 > 0 ? 1 + (shiftY / this._height0) * direction.y : 1;
        const groupLeft = direction.x === -1 ? this._left0 + shiftX : this._left0;
        const groupTop = direction.y === -1 ? this._top0 + shiftY : this._top0;
        const minWidth = direction.x === 0 ? -Infinity : 1;
        const minHeight = direction.y === 0 ? -Infinity : 1;

        for (const widget of widgets) {
            const widgetKey = widget.getWidgetKey();
            const left = Math.round(groupLeft + (this._membersLeft0[widgetKey] - this._left0) * ratioX);
            const top = Math.round(groupTop + (this._membersTop0[widgetKey] - this._top0) * ratioY);
            const width = Math.max(minWidth, Math.round(this._membersWidth0[widgetKey] * ratioX));
            const height = Math.max(minHeight, Math.round(this._membersHeight0[widgetKey] * ratioY));
            // (2)
            widget.resize(left, top, width, height, false);
        }
    };

    /**
     * A single rotated widget is resized along its own sides, which do not follow the grid. The opposite side or corner
     * stays where it is, although the widget turns around its new center.
     */
    private _resizeRotatedWidget = (widget: BaseWidget, angle: number, cursorX: number, cursorY: number, index: type_resizer_name) => {
        const direction = resizeDirections[index];
        const cos = Math.cos(angle * Math.PI / 180);
        const sin = Math.sin(angle * Math.PI / 180);
        const dx = cursorX - this._cursorX0;
        const dy = cursorY - this._cursorY0;
        const shiftX = this._calcEdgeShift(dx * cos + dy * sin, 0, this._left0, this._right0, direction.x, 0);
        const shiftY = this._calcEdgeShift(dy * cos - dx * sin, 0, this._top0, this._bottom0, direction.y, 0);
        const width = Math.round(this._width0 + shiftX * direction.x);
        const height = Math.round(this._height0 + shiftY * direction.y);
        const centerX = this._left0 + (this._width0 + shiftX * cos - shiftY * sin) / 2;
        const centerY = this._top0 + (this._height0 + shiftX * sin + shiftY * cos) / 2;
        widget.resize(Math.round(centerX - width / 2), Math.round(centerY - height / 2), width, height, false);
    };

    /** How far the dragged edge moves. It stops one pixel before the opposite edge. */
    private _calcEdgeShift = (cursor: number, cursor0: number, start0: number, end0: number, direction: -1 | 0 | 1, gridSize: number): number => {
        if (direction === 0 || end0 <= start0) {
            return 0;
        }
        let shift = cursor - cursor0;
        if (gridSize > 1.5) {
            shift = Math.round(cursor / gridSize) * gridSize - (direction === 1 ? end0 : start0);
        }
        const maxShrink = Math.max(end0 - start0 - 1, 0);
        return direction === 1 ? Math.max(shift, -maxShrink) : Math.min(shift, maxShrink);
    };

    // -------------------------- sidebar ----------------------------------

    // defined in widget, invoked in sidebar
    // (1) calculate and assign the new values, the _xxxShown are the current virtual boundary
    // (2) reset the intermediate quantities (not including this._leftShown, this._widthShown ...)
    // (3) update sidebar (basically update this._leftShown ...) and flush
    // (4) save history
    public updateFromSidebar = (event: React.SyntheticEvent | undefined, propertyName: string, propertyValue: number | string | number[] | string[] | boolean) => {
        event?.preventDefault();
        const newVal = propertyValue as number;
        const isSize = propertyName === "width" || propertyName === "height";
        if (!Number.isFinite(newVal) || (isSize && newVal < 1)) {
            // an empty field, or a size that leaves nothing to see: show the present value again
            this.calcAndSetSidebar(true);
            return;
        }

        // (1)
        let change = 0;
        switch (propertyName) {
            case "left":
                change = newVal - this._leftShown;
                this.getWidgets().forEach(widget => widget.move(change, 0, false));
                break;
            case "top":
                change = newVal - this._topShown;
                this.getWidgets().forEach(widget => widget.move(0, change, false));
                break;
            case "width":
                change = newVal - this._widthShown;
                this._resizeFromSidebar(change, 0, "D");
                break;
            case "height":
                change = newVal - this._heightShown;
                this._resizeFromSidebar(0, change, "F");
                break;
            default:
                Log.error("Unknown property from sidebar: ", propertyName);
                return;
        }
        if (change === 0) {
            return;
        }
        // (2)
        this.reset(false);
        // (3)
        this.calcAndSetSidebar(true);
        // (4)
        g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    };

    // simulate mouse-down-on-resizer --> mouse-move-on-resizer, the cursor moves from (0, 0) to (dx, dy)
    private _resizeFromSidebar = (dx: number, dy: number, index: type_resizer_name) => {
        if (dx === 0 && dy === 0) {
            return;
        }
        this.reset(false);
        this.saveInitValues(0, 0);
        this.resize(dx, dy, index, false, false);
    };

    // --------------------- elements --------------------------

    private _ElementSnapLines = () => {
        const canvas = g_widgets1.getCanvasWidget();
        if (canvas.getWidgetEdgeSnapSize() < 2.5) {
            return null;
        }
        const { width, height } = canvas.getShownSize();
        return (
            <>
                {this._snapLeft === undefined ? null : <div style={{ position: "absolute", left: this._snapLeft - 1, top: 0, width: 0, height, borderLeft: "1px dashed red" }}></div>}
                {this._snapRight === undefined ? null : <div style={{ position: "absolute", left: this._snapRight, top: 0, width: 0, height, borderLeft: "1px dashed red" }}></div>}
                {this._snapTop === undefined ? null : <div style={{ position: "absolute", left: 0, top: this._snapTop - 1, width, height: 0, borderTop: "1px dashed red" }}></div>}
                {this._snapBottom === undefined ? null : <div style={{ position: "absolute", left: 0, top: this._snapBottom, width, height: 0, borderTop: "1px dashed red" }}></div>}
            </>
        );
    };

    private _ElementRaw = () => {
        // not in an effect: it could run after the next change and take away the mark of that change
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        return (
            <>
                <div style={{ ...this.getStyle() }}>
                    {this.getWidgetsInDisplayOrder().map((widget: BaseWidget) => {
                        return widget.getElement();
                    })}
                </div>
                <this._ElementSnapLines></this._ElementSnapLines>
                {this.showSidebar() ? this.getSidebarElement() : null}
            </>
        );
    };

    private _useMemoedElement = (): boolean => {
        return !g_widgets1.getForceUpdateWidgets().has(this.getWidgetKey());
    };

    private _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    getSidebarElement = () => {
        return this.getSidebar().getElement();
    };

    getElement = () => {
        return <this._Element key={this._widgetKey}></this._Element>;
    };

    // -------------------- helper functions --------------------

    private showSidebar = (): boolean => {
        return g_widgets1.isEditing() && g_widgets1.getWidgetsSidebar().getSidebarWidgetKey() === this.getWidgetKey();
    };

    getUpdateFromWidget = () => {
        return this.getSidebar().updateFromWidget;
    };

    // --------------------- getters ----------------------------
    getWidgetKey = (): string => {
        return this._widgetKey;
    };

    getSidebar = () => {
        return this._sidebar;
    };

    getStyle = () => {
        return this._style;
    };

    getWidgets = () => {
        return this._widgets;
    };

    getWidget = (widgetKey: string): BaseWidget | undefined => {
        return this._widgets.get(widgetKey);
    };

    // --------------------- tdl -------------------
    private static _defaultTdl: type_GroupSelection2_tdl = {
        type: "GroupSelection2",
        widgetKey: "GroupSelection2",
        key: "GroupSelection2",
        style: {
            display: "inline-block",
            position: "absolute",
            top: 0,
            left: 0,
            width: 0,
            height: 0,
            backgroundColor: "red",
        },
    };

    // do not produce a new key
    static generateDefaultTdl = (): type_GroupSelection2_tdl => {
        return structuredClone(this._defaultTdl);
    };
}
