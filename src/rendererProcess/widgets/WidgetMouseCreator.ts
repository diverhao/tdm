import { getMouseEventClientX, getMouseEventClientY } from "../global/GlobalVariables";
import { rendererWindowStatus, type_widgetTypeName } from "../global/Widgets";
import { rendererWindowState } from "../windows/DisplayWindow/WindowState";
import { BaseWidget } from "./BaseWidget/BaseWidget";
import { WidgetCreator } from "./WidgetCreator";
import { defaultCanvasTdl, widgetMinHeight, widgetMinWidth } from "../../common/types/type_widget_tdl";
import { Polyline } from "./Polyline/Polyline";

export class WidgetMouseCreator {
    private readonly _widgetCreator: WidgetCreator;

    constructor(widgetCreator: WidgetCreator) {
        this._widgetCreator = widgetCreator;
    }

    getWidgetCreator = (): WidgetCreator => {
        return this._widgetCreator;
    };


    // ----------------------------- create widge from mouse ---------------------------------
    // Create widget from mouse
    // todo: horizontal and vertical lines:
    //       https://stackoverflow.com/questions/58673089/vertical-and-horizontal-lines-that-always-intersect-mouse-cursor

    // temporary functions
    private _tmp_handleMouseDownOnCreatingWidget: any;
    private _tmp_handleMouseClickOnCreatingWidget: any;
    private _tmp_handleMouseDoubleClickOnCreatingWidget: any;
    private _tmp_handleMouseMoveOnCreatingWidget: any;
    private _tmp_handleMouseUpOnCreatingWidget: any;
    private _tmp_handleEscKeyOnCreatingWidget: any;

    /**
     * Create a widget using mouse.
     *
     * (1) deselect all widgets
     *
     * (2) change renderer window status to "creatingWidget". The mouse-down event is ignored on widgets and cavas
     *
     * (3) change mouse cursor style to "crosshair"
     *
     * (4) add mouse-down event listener
     * @param {type_widgetTypeName} widgetType Type of a widget, a string
     */
    createWidgetFromMouse = (widgetTypeName: type_widgetTypeName) => {
        // (1)
        this.getWidgetCreator().getWidgetsManager().deselectAllWidgets(true);
        // (2)
        this.getWidgetCreator().getWidgetsManager().getRoot().getWindowState().setState(rendererWindowState.creatingWidget);
        // (3)
        document.body.style.cursor = "crosshair";
        // (4)
        if (widgetTypeName === "Polyline") {
            this._tmp_handleMouseClickOnCreatingWidget = (event: MouseEvent) => {
                this._handleMouseClickOnCreatingPolylineWidget(event, widgetTypeName);
            };
            window.addEventListener("click", this._tmp_handleMouseClickOnCreatingWidget);
        } else {
            this._tmp_handleMouseDownOnCreatingWidget = (event: MouseEvent) => {
                this._handleMouseDownOnCreatingWidget(event, widgetTypeName);
            };
            window.addEventListener("mousedown", this._tmp_handleMouseDownOnCreatingWidget);
        }
    };

    /**
     * Handler for mouse down event in creatingWidget mode: create a widget in mouse selection region <br>
     *
     * (1) record the cusor position, it is the origin <br>
     *
     * (2) create widget: size = 0, (x, y) = mouse position <br>
     *
     * (3) select this widget, so that the sidebar can be correctly shown <br>
     *
     * (4) start to listen to mouse-move and mouse-up events. <br>
     *
     * (5) listen to Escape key down event, when this key is pressed, cancel the widget creation <br>
     */
    private _handleMouseDownOnCreatingWidget = (event: MouseEvent, widgetType: type_widgetTypeName) => {
        // cancel if any other mouse button down, undo the above createWidgetFromMouse() function
        if (event.button !== 0) {
            this.getWidgetCreator().getWidgetsManager().getRoot().getWindowState().setState(rendererWindowState.editing);
            document.body.style.cursor = "default";
            window.removeEventListener("mousedown", this._tmp_handleMouseDownOnCreatingWidget);
            return;
        }

        // handled by this._handleMouseClickOnCreatingWidget()
        if (widgetType === "Polyline") {
            return;
        }

        // (1)
        // const cursorX = event.clientX;
        // const cursorY = event.clientY;
        const cursorX = getMouseEventClientX(event);
        const cursorY = getMouseEventClientY(event);
        // (2)
        const widgetTdl = this.getWidgetCreator().createWidgetDefaultTdl(widgetType, cursorX, cursorY, 0, 0);
        const widget = this.getWidgetCreator().createWidget(widgetTdl, false);

        if (!(widget instanceof BaseWidget)) {
            const errMsg = `Only BaseWidget can be created in mouse`;
            throw new Error(errMsg);
        } else {
            widget.createSidebar();
        }
        // (3)
        widget.simpleSelect(true);
        // (4)
        this._tmp_handleMouseMoveOnCreatingWidget = (event: MouseEvent) => this._handleMouseMoveOnCreatingWidget(event, widget, cursorX, cursorY);
        this._tmp_handleMouseUpOnCreatingWidget = (event: MouseEvent) => this._handleMouseUpOnCreatingWidget(event, widget);
        window.addEventListener("mousemove", this._tmp_handleMouseMoveOnCreatingWidget);
        window.addEventListener("mouseup", this._tmp_handleMouseUpOnCreatingWidget);

        // (5)
        this._tmp_handleEscKeyOnCreatingWidget = (e: KeyboardEvent) => {
            if (e.key == "Escape") {
                // (1) cancel all events, reset renderer window status, restore mouse cursor shape
                this._tmp_handleMouseUpOnCreatingWidget(undefined);
                // (2) delete this widget with flush
                const widgetKey = widget.getWidgetKey();
                this.getWidgetCreator().removeBaseWidget(widgetKey, true);
            }
        };
        window.addEventListener("keydown", this._tmp_handleEscKeyOnCreatingWidget);
    };

    /**
     * Handler when mouse moves upon widget creation. Because we pass local values to this function,
     * we have to assign this function to another function defined in this._handleMouseDonwOnCreatingWidget() <br>
     *
     * (1) resize the widget. We can resize the widget to any direction. <br>
     *
     * (2) update sidebar <br>
     *
     * @param {BaseWidget} widget The widget that is being created
     * @param {number} cursorX0 The initial cursor X value when we create the widget
     * @param {number} cursorY0 The initial cursor Y value when we create the widget
     */
    private _handleMouseMoveOnCreatingWidget = (event: MouseEvent, widget: BaseWidget, cursorX0: number, cursorY0: number) => {
        // const cursorX = event.clientX;
        // const cursorY = event.clientY;
        const cursorX = getMouseEventClientX(event);
        const cursorY = getMouseEventClientY(event);
        // (1)
        if (cursorX > cursorX0 && cursorY > cursorY0) {
            // resize "E"
            widget.resize(cursorX0, cursorY0, cursorX - cursorX0, cursorY - cursorY0, true);
        } else if (cursorX > cursorX0 && cursorY < cursorY0) {
            // resize "C"
            widget.resize(cursorX0, cursorY, cursorX - cursorX0, cursorY0 - cursorY, true);
        } else if (cursorX < cursorX0 && cursorY > cursorY0) {
            // resize "G"
            widget.resize(cursorX, cursorY0, cursorX0 - cursorX, cursorY - cursorY0, true);
        } else if (cursorX < cursorX0 && cursorY < cursorY0) {
            // resize "A"
            widget.resize(cursorX, cursorY, cursorX0 - cursorX, cursorY0 - cursorY, true);
        } else {
            // do nothing
        }
        // (3)
        this.getWidgetCreator().getWidgetsManager().getWidgetEditor().updateSidebar(true);
    };

    /**
     * Handler for mouse up event when we create a widget <br>
     *
     * (1) if widget size in any direction is smaller than grid size (default 10) or min width (default 10) <br>
     *
     * (2) snap to grids: move, then resize <br>
     *
     * (3) change renderer window status to "editing" <br>
     *
     * (4) change back mouse cursor shape <br>
     *
     * (5) remove mouse-down, mouse-move and mouse-up event listeners <br>
     *
     * (6) remove Escape key down event listener <br>
     *
     */
    private _handleMouseUpOnCreatingWidget = (event: MouseEvent | undefined, widget: BaseWidget) => {

        const canvas = this.getWidgetCreator().getWidgetsManager().getCanvasWidget();
        let xGridSize = canvas.getXGridSize();
        let yGridSize = canvas.getYGridSize();

        // (1)
        const width = widget.getStyle().width;
        const height = widget.getStyle().height;
        widget.getStyle().width = Math.max(width, widgetMinWidth, xGridSize);
        widget.getStyle().height = Math.max(height, widgetMinHeight, yGridSize);

        // (2)
        widget.getStyle().left = Math.round(widget.getStyle().left / xGridSize) * xGridSize;
        widget.getStyle().top = Math.round(widget.getStyle().top / yGridSize) * yGridSize;
        widget.getStyle().width = Math.round(widget.getStyle().width / xGridSize) * xGridSize;
        widget.getStyle().height = Math.round(widget.getStyle().height / yGridSize) * yGridSize;
        this.getWidgetCreator().getWidgetsManager().getWidgetEditor().updateSidebar(true);

        // (3)
        this.getWidgetCreator().getWidgetsManager().getRoot().getWindowState().setState(rendererWindowState.editing);
        // (4)
        document.body.style.cursor = "default";
        // (5)
        window.removeEventListener("mousedown", this._tmp_handleMouseDownOnCreatingWidget);
        window.removeEventListener("mousemove", this._tmp_handleMouseMoveOnCreatingWidget);
        window.removeEventListener("mouseup", this._tmp_handleMouseUpOnCreatingWidget);
        // (6)
        window.removeEventListener("keydown", this._tmp_handleEscKeyOnCreatingWidget);
    };

    // -------------- Polyline widget creation ---------------

    _tmp_polylineWidget: undefined | Polyline;

    private _handleMouseClickOnCreatingPolylineWidget = (event: MouseEvent, widgetType: type_widgetTypeName) => {
        // handled by this._handleMouseDownOnCreatingWidget()
        if (widgetType !== "Polyline") {
            return;
        }
        // cancel if any other mouse button down, undo the above createWidgetFromMouse() function
        if (event.button !== 0) {
        this.getWidgetCreator().getWidgetsManager().getRoot().getWindowState().setState(rendererWindowState.editing);
            document.body.style.cursor = "default";
            if (this._tmp_polylineWidget !== undefined) {
                const widgetKey = this._tmp_polylineWidget.getWidgetKey();
                this.getWidgetCreator().removeBaseWidget(widgetKey, true);
            }

            window.removeEventListener("click", this._tmp_handleMouseClickOnCreatingWidget);
            window.removeEventListener("mousemove", this._tmp_handleMouseMoveOnCreatingWidget);
            window.removeEventListener("dblclick", this._tmp_handleMouseDoubleClickOnCreatingWidget);
            window.removeEventListener("keydown", this._tmp_handleEscKeyOnCreatingWidget);
            return;
        }

        // (1)
        // const cursorX = event.clientX;
        // const cursorY = event.clientY;
        const cursorX = getMouseEventClientX(event);
        const cursorY = getMouseEventClientY(event);
        // (2)
        if (this._tmp_polylineWidget === undefined) {
            // this.polylineWidgetCreated = true;
            const widgetTdl = this.getWidgetCreator().createWidgetDefaultTdl(widgetType, cursorX, cursorY, 0, 0);
            const widget = this.getWidgetCreator().createWidget(widgetTdl, false);
            this._tmp_polylineWidget = widget as Polyline;
            if (!(widget instanceof BaseWidget)) {
                const errMsg = `Only BaseWidget can be created in mouse`;
                throw new Error(errMsg);
            } else {
                widget.createSidebar();
            }
            // do not select this object
            // widget.simpleSelect(true);
            // (3)
            // (4)
            this._tmp_handleMouseMoveOnCreatingWidget = (event: MouseEvent) =>
                this._handleMouseMoveOnCreatingPolylineWidget(event, widget, cursorX, cursorY);
            this._tmp_handleMouseDoubleClickOnCreatingWidget = (event: MouseEvent) => this._handleMouseDoubleClickOnCreatingPolylineWidget(event, widget);
            window.addEventListener("mousemove", this._tmp_handleMouseMoveOnCreatingWidget);
            window.addEventListener("dblclick", this._tmp_handleMouseDoubleClickOnCreatingWidget);
        }
        if (this._tmp_polylineWidget !== undefined) {
            if (this._tmp_polylineWidget.getPointsRelativeX().length <= 1) {
                this._tmp_polylineWidget.updateWidgetAddPoint(cursorX, cursorY);
            }
            this._tmp_polylineWidget.updateWidgetAddPoint(cursorX, cursorY);
        }

        // (5)
        // cannot use "if (this._tmp_polylineWidget === undefined)" because this._tmp_polylineWidget is already created
        // and this step has to be done after the this._tmp_handleMouseDoubleClickOnCreatingWidget is created
        // however, it requires the this._tmp_polylineWidget object. So, we remove the Esc keydown event then add it
        // to avoid multiple Esc keydown event listeners
        window.removeEventListener("keydown", this._tmp_handleEscKeyOnCreatingWidget);
        this._tmp_handleEscKeyOnCreatingWidget = (e: KeyboardEvent) => {
            if (e.key == "Escape") {
                // (1) cancel all events, reset renderer window status, restore mouse cursor shape
                this._tmp_handleMouseDoubleClickOnCreatingWidget(undefined, this._tmp_polylineWidget);
                // (2) delete this widget with flush
                // if (this._tmp_polylineWidget !== undefined) {
                // 	const widgetKey = this._tmp_polylineWidget.getWidgetKey();
                // 	this.removeWidget(widgetKey, true, true);
                // }
            }
        };
        window.addEventListener("keydown", this._tmp_handleEscKeyOnCreatingWidget);
    };

    // create a virtual point, and flush this widget
    private _handleMouseMoveOnCreatingPolylineWidget = (event: MouseEvent, widget: BaseWidget, cursorX0: number, cursorY0: number) => {
        // const cursorX = event.clientX;
        // const cursorY = event.clientY;
        const cursorX = getMouseEventClientX(event);
        const cursorY = getMouseEventClientY(event);
        (widget as Polyline).updateWidgetRemovePoint();
        (widget as Polyline).updateWidgetAddPoint(cursorX, cursorY);
        this.getWidgetCreator().getWidgetsManager().getWidgetEditor().updateSidebar(true);
    };

    /**
     * When event is "undefined", we are canceling the creation of this Polyline widget
     */
    private _handleMouseDoubleClickOnCreatingPolylineWidget = (event: MouseEvent | undefined, widget: BaseWidget) => {
        if (widget.getType() !== "Polyline") {
            return;
        }

        if (event !== undefined) {
            // (1)
            // const cursorX = event.clientX;
            // const cursorY = event.clientY;
            const cursorX = getMouseEventClientX(event);
            const cursorY = getMouseEventClientY(event);
            // move
            (widget as Polyline).updateWidgetRemovePoint();
            // single click
            (widget as Polyline).updateWidgetRemovePoint();
            // single click
            (widget as Polyline).updateWidgetRemovePoint();
            (widget as Polyline).updateWidgetAddPoint(cursorX, cursorY);

            if ((widget as Polyline).getPointsRelativeX().length < 2) {
                // remove it
                this.getWidgetCreator().removeBaseWidget(widget.getWidgetKey(), true);
            }

            widget.simpleSelect(true);
        }
        this.getWidgetCreator().getWidgetsManager().getWidgetEditor().updateSidebar(true);

        // we are canceling the creation of this widget: destroy the newly created data
        if (event === undefined) {
            if (this._tmp_polylineWidget !== undefined) {
                const widgetKey = this._tmp_polylineWidget.getWidgetKey();
                this.getWidgetCreator().removeBaseWidget(widgetKey, true);
            }
        }
        this._tmp_polylineWidget = undefined;

        // (2)
        this.getWidgetCreator().getWidgetsManager().getRoot().getWindowState().setState(rendererWindowState.editing);
        // (3)
        document.body.style.cursor = "default";
        // (4)
        window.removeEventListener("click", this._tmp_handleMouseClickOnCreatingWidget);
        window.removeEventListener("mousemove", this._tmp_handleMouseMoveOnCreatingWidget);
        window.removeEventListener("dblclick", this._tmp_handleMouseDoubleClickOnCreatingWidget);
        // (5)
        window.removeEventListener("keydown", this._tmp_handleEscKeyOnCreatingWidget);
    };

}
