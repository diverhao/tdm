import * as React from "react";
import type { DataViewerPlot } from "./DataViewerPlot";
import type { type_DataViewer_yAxis } from "../../../common/types/type_widget_tdl";
import { calcMousePosition, mapPointToXy, undoRotationOfMovement } from "../../global/PlotHelpers";

/** Zooms a DataViewerPlot with the mouse wheel, and pans it while it is dragged. */
export class DataViewerPlotMouseHelper {
    _plot: DataViewerPlot;

    // Where the mouse was at the last event while the trace is dragged. The distance is not taken from
    // event.movementX, in a zoomed window that is in screen pixels and not in the pixels of the plot.
    private _lastDragX: number = 0;
    private _lastDragY: number = 0;
    private _pansX: boolean = false;
    private _pansY: boolean = false;

    constructor(plot: DataViewerPlot) {
        this._plot = plot;
    }

    getPlot = () => {
        return this._plot;
    };

    // ------------------ wheel ----------------------

    /**
     * The wheel zooms the time axis, together with the Ctrl key the selected Y axis.
     */
    handleWheelOnPlot = (event: WheelEvent) => {
        // a sideways scroll on a trackpad is not a zoom
        if (event.deltaY === 0 || this.getPlot().getSelectedYAxis() === undefined) {
            return;
        }
        // a display that is larger than its window would scroll, too
        event.preventDefault();
        if (event.ctrlKey) {
            this.handleWheelOnPlotY(event);
        } else {
            this.handleWheelOnPlotX(event);
        }
    };

    /**
     * Factor by which one step of the mouse wheel changes the range of an axis. It is less than 1 when zooming in.
     */
    private calcZoomRatio = (event: WheelEvent) => {
        const zoomFactor = this.getPlot().getText()["axisZoomFactor"];
        return event.deltaY < 0 ? 1 / zoomFactor : zoomFactor;
    };

    /**
     * The time and the value under the mouse. The event must come from the plot region element.
     */
    private calcValuesAtMouse = (event: WheelEvent, yAxis: type_DataViewer_yAxis): [number, number] => {
        const plot = this.getPlot();
        const [width, height] = [plot.getPlotWidth(), plot.getPlotHeight()];
        const [pointX, pointY] = calcMousePosition(event, event.currentTarget as Element, width, height, plot.getStyle().transform);
        const { scale, xValMin, xValMax, yValMin, yValMax } = yAxis["ticksInfo"];
        return mapPointToXy(pointX, pointY, xValMin, xValMax, yValMin, yValMax, width, height, scale);
    };

    /**
     * rotate mouse wheel to zoom x-direction
     */
    handleWheelOnPlotX = (event: WheelEvent) => {
        const plot = this.getPlot();
        const yAxis = plot.getSelectedYAxis();
        if (yAxis === undefined) {
            return;
        }

        const ratio = this.calcZoomRatio(event);
        const xAxis = plot.xAxis;
        if (plot.traceIsMoving) {
            xAxis.valMin = xAxis.valMax - (xAxis.valMax - xAxis.valMin) * ratio;
            plot.moveXAxisToNow();
        } else {
            const [valXMid] = this.calcValuesAtMouse(event, yAxis);
            xAxis.valMin = valXMid - (valXMid - xAxis.valMin) * ratio;
            xAxis.valMax = valXMid + (xAxis.valMax - valXMid) * ratio;
        }

        plot.updatePlot();
    };

    /**
     * rotate mouse wheel to zoom y-direction, ctrl key must be pressed
     */
    handleWheelOnPlotY = (event: WheelEvent) => {
        const plot = this.getPlot();
        const yAxis = plot.getSelectedYAxis();
        if (yAxis === undefined) {
            return;
        }

        const ratio = this.calcZoomRatio(event);
        const [, valYMid] = this.calcValuesAtMouse(event, yAxis);
        const mid = yAxis.displayScale === "Log10" ? Math.log10(valYMid) : valYMid;
        plot.changeYRange(yAxis, (min, max) => [mid - (mid - min) * ratio, mid + (max - mid) * ratio]);

        if (plot.traceIsMoving) {
            plot.moveXAxisToNow();
        }

        plot.updatePlot();
    };

    // ------------------ drag ----------------------

    /**
     * drag with the left button to pan the x-direction, with the right button to pan the y-direction
     */
    handleMouseDownOnPlot = (event: React.MouseEvent) => {
        this._lastDragX = event.clientX;
        this._lastDragY = event.clientY;
        this._pansX ||= event.button === 0;
        this._pansY ||= event.button === 2;
        window.addEventListener("mousemove", this.handleMouseMoveOnPlot);
        window.addEventListener("mouseup", this.handleMouseUpOnPlot);
    };

    private handleMouseMoveOnPlot = (event: MouseEvent) => {
        if (event.buttons === 0) {
            // the window did not notice that the button was released
            this.stopDragging();
            return;
        }
        const plot = this.getPlot();
        const [dx, dy] = undoRotationOfMovement(event.clientX - this._lastDragX, event.clientY - this._lastDragY, plot.getStyle().transform);
        this._lastDragX = event.clientX;
        this._lastDragY = event.clientY;

        if (this._pansX) {
            plot.traceIsMoving = false;
        }
        const yAxis = plot.getSelectedYAxis();
        if (yAxis === undefined || !(this._pansX || this._pansY)) {
            return;
        }
        if (this._pansX) {
            this.panX(dx);
        }
        if (this._pansY) {
            event.preventDefault();
            this.panY(yAxis, dy);
        }
        plot.updatePlot();
    };

    private panX = (pointDx: number) => {
        const plot = this.getPlot();
        const xAxis = plot.xAxis;
        const dt = pointDx / plot.getPlotWidth() * (xAxis.valMax - xAxis.valMin);
        xAxis.valMin = xAxis.valMin - dt;
        xAxis.valMax = xAxis.valMax - dt;
    };

    private panY = (yAxis: type_DataViewer_yAxis, pointDy: number) => {
        const plot = this.getPlot();
        // the range on the screen, on a Log10 scale it can differ from that of the axis
        const { yValMin, yValMax } = yAxis["ticksInfo"];
        const range = yAxis.displayScale === "Log10" ? Math.log10(yValMax / yValMin) : yValMax - yValMin;
        const dy = pointDy / plot.getPlotHeight() * range;
        plot.changeYRange(yAxis, (min, max) => [min + dy, max + dy]);

        if (plot.traceIsMoving) {
            plot.moveXAxisToNow();
        }
    };

    handleMouseUpOnPlot = (event: MouseEvent) => {
        event.preventDefault();
        this.stopDragging();
    };

    stopDragging = () => {
        this._pansX = false;
        this._pansY = false;
        window.removeEventListener("mousemove", this.handleMouseMoveOnPlot);
        window.removeEventListener("mouseup", this.handleMouseUpOnPlot);
    };
}
