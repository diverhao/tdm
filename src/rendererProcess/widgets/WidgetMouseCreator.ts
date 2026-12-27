import { calcSidebarWidth, getMouseEventClientX, getMouseEventClientY, getWindowVerticalScrollBarWidth } from "../global/GlobalVariables";
import { snapToGrid } from "../global/snapToGrid";
import { rendererWindowState } from "../windows/DisplayWindow/WindowState";
import { BaseWidget } from "./BaseWidget/BaseWidget";
import type { WidgetCreator } from "./WidgetCreator";
import { type_base_widget_type_name, widgetMinHeight, widgetMinWidth } from "../../common/types/type_widget_tdl";
import type { Polyline } from "./Polyline/Polyline";

/**
 * Create a widget by drawing it with the mouse.
 *
 * Most widgets are drawn with one drag, a Polyline with one click for each point and a
 * double click at the end. The window state is `creatingWidget` until the widget is
 * finished, which registers one action, or the creation is cancelled, which registers none.
 *
 * todo: horizontal and vertical lines:
 * https://stackoverflow.com/questions/58673089/vertical-and-horizontal-lines-that-always-intersect-mouse-cursor
 */
export class WidgetMouseCreator {
    private readonly _widgetCreator: WidgetCreator;

    // Removes all window listeners of the present creation, undefined when there is none.
    private _creation: AbortController | undefined;
    // The unfinished widget, undefined until the first mouse press.
    private _widget: BaseWidget | undefined;

    constructor(widgetCreator: WidgetCreator) {
        this._widgetCreator = widgetCreator;
    }

    getWidgetCreator = (): WidgetCreator => {
        return this._widgetCreator;
    };

    private getWidgetsManager = () => this.getWidgetCreator().getWidgetsManager();

    /**
     * Wait for the user to draw a widget.
     *
     * (1) deselect all widgets
     *
     * (2) change renderer window status to "creatingWidget". The mouse-down event is ignored on widgets and canvas
     *
     * (3) change mouse cursor style to "crosshair"
     *
     * (4) listen to the mouse. Any button but the left one, or the Escape key, cancels the creation
     * @param {type_base_widget_type_name} widgetTypeName Type of a base widget, a string
     */
    createWidgetFromMouse = (widgetTypeName: type_base_widget_type_name) => {
        this.cancel(false);
        if (!this.getWidgetsManager().isEditing()) {
            return;
        }
        // (1)
        this.getWidgetsManager().deselectAllWidgets(true);
        // (2)
        this.getWidgetsManager().getRoot().getWindowState().setState(rendererWindowState.creatingWidget);
        // (3)
        document.body.style.cursor = "crosshair";
        // (4)
        this._creation = new AbortController();
        const { signal } = this._creation;
        window.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Escape") this.cancel(true);
        }, { signal });
        window.addEventListener("mousedown", (event: MouseEvent) => {
            if (event.button !== 0) {
                this.cancel(true);
            } else if (widgetTypeName !== "Polyline" && this._widget === undefined && this.isOnDisplay(event)) {
                this.startDrag(event, widgetTypeName, signal);
            }
        }, { signal });
        if (widgetTypeName === "Polyline") {
            window.addEventListener("click", (event: MouseEvent) => {
                if (this.isOnDisplay(event)) this.addPolylinePoint(event, signal);
            }, { signal });
        }
    };

    /** The sidebar covers the right side of the window, a click on it does not draw. */
    private isOnDisplay = (event: MouseEvent): boolean => {
        return event.clientX < window.innerWidth - calcSidebarWidth() - getWindowVerticalScrollBarWidth();
    };

    /**
     * Give up the present creation, if there is one, and remove its unfinished widget.
     *
     * Also called when the display starts to run or is replaced.
     */
    cancel = (flush: boolean) => {
        const widget = this._widget;
        this.stop();
        if (widget !== undefined) {
            this.getWidgetCreator().removeBaseWidget(widget.getWidgetKey(), flush);
        }
    };

    /** Whether there is an unfinished widget. */
    isDrawing = (): boolean => {
        return this._widget !== undefined;
    };

    getUnfinishedWidgetKey = (): string | undefined => {
        return this._widget?.getWidgetKey();
    };

    /** Stop listening to the mouse, restore the cursor and go back to the "editing" state. */
    private stop = () => {
        if (this._creation === undefined) {
            return;
        }
        this._creation.abort();
        this._creation = undefined;
        this._widget = undefined;
        document.body.style.cursor = "default";
        const windowState = this.getWidgetsManager().getRoot().getWindowState();
        if (windowState.getState() === rendererWindowState.creatingWidget) {
            windowState.setState(rendererWindowState.editing);
        }
    };

    /** The new widget is complete: it becomes one step of the history. */
    private finish = () => {
        this.stop();
        this.getWidgetsManager().getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    };

    // --------------------- all widgets except the Polyline ---------------------

    /** Create a widget of one pixel at the cursor and select it, so that its sidebar is shown. */
    private startDrag = (event: MouseEvent, widgetType: type_base_widget_type_name, signal: AbortSignal) => {
        const x0 = getMouseEventClientX(event);
        const y0 = getMouseEventClientY(event);
        const widget = this.createWidget(widgetType, x0, y0);
        widget.simpleSelect(true);
        window.addEventListener("mousemove", (event: MouseEvent) => {
            if (event.buttons === 0) {
                // the page has not seen the release
                this.finishDrag(widget);
            } else {
                this.resizeWidget(event, widget, x0, y0);
            }
        }, { signal });
        window.addEventListener("mouseup", (event: MouseEvent) => {
            this.resizeWidget(event, widget, x0, y0);
            this.finishDrag(widget);
        }, { signal });
    };

    private createWidget = (widgetType: type_base_widget_type_name, x: number, y: number): BaseWidget => {
        const widgetTdl = this.getWidgetCreator().createBaseWidgetDefaultTdl(widgetType, x, y, 1, 1);
        const widget = this.getWidgetsManager().createBaseWidget(widgetTdl, false);
        this._widget = widget;
        return widget;
    };

    /** The widget fills the rectangle between the start position and the cursor, which can be a line. */
    private resizeWidget = (event: MouseEvent, widget: BaseWidget, x0: number, y0: number) => {
        const x = getMouseEventClientX(event);
        const y = getMouseEventClientY(event);
        widget.resize(Math.min(x, x0), Math.min(y, y0), Math.max(Math.abs(x - x0), 1), Math.max(Math.abs(y - y0), 1), false);
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(true);
    };

    /** Give the widget at least the minimum size and one grid step, then snap it to the grid. */
    private finishDrag = (widget: BaseWidget) => {
        const canvas = this.getWidgetsManager().getCanvasWidget();
        const xGridSize = canvas.getXGridSize();
        const yGridSize = canvas.getYGridSize();
        const style = widget.getStyle();
        style.width = snapToGrid(Math.max(style.width, widgetMinWidth, xGridSize), xGridSize);
        style.height = snapToGrid(Math.max(style.height, widgetMinHeight, yGridSize), yGridSize);
        style.left = snapToGrid(style.left, xGridSize);
        style.top = snapToGrid(style.top, yGridSize);
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(true);
        this.finish();
    };

    // -------------------------------- Polyline ----------------------------------

    /** The last point of the unfinished line follows the cursor, each click adds the next one. */
    private addPolylinePoint = (event: MouseEvent, signal: AbortSignal) => {
        const x = getMouseEventClientX(event);
        const y = getMouseEventClientY(event);
        const polyline = (this._widget ?? this.startPolyline(x, y, signal)) as Polyline;
        // the point that followed the cursor is where the last mouse move was, the first click has none
        polyline.updateWidgetRemovePoint();
        polyline.updateWidgetAddPoint(x, y);
        polyline.updateWidgetAddPoint(x, y);
    };

    private startPolyline = (x: number, y: number, signal: AbortSignal): BaseWidget => {
        // it is selected when it is finished
        const polyline = this.createWidget("Polyline", x, y) as Polyline;
        window.addEventListener("mousemove", (event: MouseEvent) => this.movePolylinePoint(event, polyline), { signal });
        window.addEventListener("dblclick", (event: MouseEvent) => {
            if (this.isOnDisplay(event)) this.finishPolyline(event, polyline);
        }, { signal });
        return polyline;
    };

    private movePolylinePoint = (event: MouseEvent, polyline: Polyline) => {
        polyline.updateWidgetRemovePoint();
        polyline.updateWidgetAddPoint(getMouseEventClientX(event), getMouseEventClientY(event));
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(true);
    };

    private finishPolyline = (event: MouseEvent, polyline: Polyline) => {
        // the point that follows the cursor and one point for each click of the double click
        polyline.updateWidgetRemovePoint();
        polyline.updateWidgetRemovePoint();
        polyline.updateWidgetRemovePoint();
        polyline.updateWidgetAddPoint(getMouseEventClientX(event), getMouseEventClientY(event));
        if (polyline.getPointsRelativeX().length < 2) {
            // too short for a line
            this.cancel(true);
            return;
        }
        polyline.simpleSelect(true);
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(true);
        this.finish();
    };
}
