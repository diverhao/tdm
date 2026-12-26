import * as React from "react";
import type { LineSegments2 } from "three/examples/jsm/lines/LineSegments2";
import { createCurveColor, usePlotCanvas } from "../../global/PlotCanvas";
import { lazyThree } from "../../lazy/lazyLibraries";
import type { DataViewerPlot } from "./DataViewerPlot";

/** Draws the traces of a Data Viewer with WebGL. */
export class DataViewerPlotWebGl {
    private readonly _plot: DataViewerPlot;

    constructor(plot: DataViewerPlot) {
        this._plot = plot;
    }

    getPlot = () => {
        return this._plot;
    };

    _ElementLines = () => {
        const plot = this.getPlot();
        const mountRef = usePlotCanvas(plot, this.createLines, () => plot.updatePlot());

        // positioned, otherwise the grid lines are drawn over the traces
        return <div ref={mountRef} style={{ position: "relative", width: plot.getPlotWidth(), height: plot.getPlotHeight() }} />;
    };

    /** The lines of all traces, without those that are hidden or have nothing to show. */
    private createLines = (): LineSegments2[] => {
        const plot = this.getPlot();
        const lines: LineSegments2[] = [];
        plot.yAxes.forEach((yAxis, index) => {
            const segments = yAxis.show ? plot.mapXYsToSegmentsWebGl(index) : undefined;
            if (segments === undefined || segments.length === 0) {
                return;
            }
            const three = lazyThree();
            const geometry = new three.LineSegmentsGeometry();
            geometry.setPositions(segments);
            const material = new three.LineMaterial({
                ...createCurveColor(yAxis.lineColor),
                worldUnits: false,
                linewidth: yAxis.lineWidth,
                resolution: new three.Vector2(plot.getPlotWidth(), plot.getPlotHeight()),
            });
            lines.push(new three.LineSegments2(geometry, material));
        });
        return lines;
    };
}
