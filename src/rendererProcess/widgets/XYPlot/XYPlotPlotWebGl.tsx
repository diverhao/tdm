import * as React from "react";
import type { BufferGeometry, Points, ShaderMaterial } from "three";
import type { LineSegments2 } from "three/examples/jsm/lines/LineSegments2";
import { createCurveColor, usePlotCanvas } from "../../global/PlotCanvas";
import { lazyThree } from "../../lazy/lazyLibraries";
import { type_XYPlot_yAxis as type_yAxis } from "../../../common/types/type_widget_tdl";
import { XYPlotPlot } from "./XYPlotPlot";

type type_curve = Points<BufferGeometry, ShaderMaterial> | LineSegments2;

/** The shapeType in the shader below. Other point types are drawn as circles. */
const pointShapes: Record<string, number | undefined> = {
    square: 0,
    circle: 1,
    diamond: 2,
    triangle: 3,
    x: 4,
    asterisk: 5,
};

/**
 * The line styles, all lengths are in units of the line width. Each dash has a start and a length, and the
 * pattern repeats after its period.
 */
const linePatterns: Record<string, { dashes: [start: number, length: number][], period: number } | undefined> = {
    dotted: { dashes: [[0, 1]], period: 3 },
    dashed: { dashes: [[0, 4]], period: 6 },
    "dash-dot": { dashes: [[0, 4], [6, 1]], period: 9 },
    "dash-dot-dot": { dashes: [[0, 4], [6, 1], [9, 1]], period: 12 },
};

/** A color for the shader: "rgba(255, 0, 0, 1)" becomes "1, 0, 0, 1". Everything else than an rgba color is black. */
const calcWebGlShadeColor = (rgbaColor: string) => {
    const black = "0.0, 0.0, 0.0, 1.0";
    const colorStrs = rgbaColor.replace("rgba", "").replace("rgb", "").replace("(", "").replace(")", "").split(",");
    const [red, green, blue, alpha] = colorStrs.map(parseFloat);
    if (colorStrs.length !== 4 || [red, green, blue, alpha].some(isNaN)) {
        return black;
    }
    return `${red / 255}, ${green / 255}, ${blue / 255}, ${alpha}`;
};

/** Draws the curves of an XY Plot with WebGL. */
export class XYPlotPlotWebGl {
    _plot: XYPlotPlot;

    constructor(plot: XYPlotPlot) {
        this._plot = plot;
    }

    getPlot = () => {
        return this._plot;
    }

    _ElementLinesWebGl = () => {
        const plot = this.getPlot();
        const mountRef = usePlotCanvas(plot, this.createCurves, () => plot.forceUpdate({}));
        // positioned, otherwise the grid lines are drawn over the curves
        return <div ref={mountRef} style={{ position: "relative", width: plot.getPlotWidth(), height: plot.getPlotHeight() }} />;
    };

    /** The points and lines of all traces, without the ones that have nothing to show. */
    private createCurves = (): type_curve[] => {
        const curves: type_curve[] = [];
        this.getPlot().yAxes.forEach((yAxis, index) => {
            if (yAxis.pointType !== "none") {
                const positions = this.getPlot().mapXYsToPointsWebGl(index);
                if (positions.length > 0) {
                    curves.push(this.createPoints(yAxis, positions));
                }
            }
            if (yAxis.lineStyle !== "none") {
                const segments = this.getPlot().mapXYsToSegmentsWebGl(index);
                if (segments.length > 0) {
                    curves.push(...this.createLines(yAxis, segments));
                }
            }
        });
        return curves;
    };

    private createPoints = (yAxis: type_yAxis, positions: Float32Array) => {
        const three = lazyThree();
        const geometry = new three.BufferGeometry();
        geometry.setAttribute("position", new three.BufferAttribute(positions, 3));
        const material = new three.ShaderMaterial({
            uniforms: {
                // for some shapes, the actual point size is different from pointSize value
                // scale by devicePixelRatio so the visual size matches CSS pixels (e.g. SVG)
                size: { value: yAxis.pointSize * window.devicePixelRatio },
                shapeType: { value: pointShapes[yAxis.pointType] ?? pointShapes.circle },
            },
            vertexShader: `
                uniform float size;
                void main() {
                  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                  gl_PointSize = size;
                }
            `,
            fragmentShader: `
                uniform int shapeType;
                void main() {
                  // Get coordinate within the point
                  vec2 coord = gl_PointCoord - vec2(0.5);
                  gl_FragColor = vec4(${calcWebGlShadeColor(yAxis.lineColor)});

                  if (shapeType == 0) {
                    // Default square (built-in behavior)
                  }
                  else if (shapeType == 1) {
                    // Circle - discard fragments outside radius
                    float radius = length(coord);
                    if (radius > 0.5) discard;
                  }
                  else if (shapeType == 2) {
                    // Diamond
                    float diamond = abs(coord.x) + abs(coord.y);
                    if (diamond > 0.5) discard;
                  }
                  else if (shapeType == 3) {
                    // Triangle
                    // The tip is at the top, where gl_PointCoord.y is 0
                    if (coord.y > 0.25) discard; // Bottom cutoff
                    if (abs(coord.x) > 0.5 * (0.5 + coord.y)) discard; // Sides
                  }
                  else if (shapeType == 4) {
                    // X
                    float lineWidth = 0.1;
                    float diagonal1 = abs(coord.x + coord.y);
                    float diagonal2 = abs(coord.x - coord.y);
                    if (diagonal1 > lineWidth && diagonal2 > lineWidth) discard;
                  }
                  else if (shapeType == 5) {
                    // Asterisk
                    float lineWidth = 0.08;
                    float angle = atan(coord.y, coord.x);
                    float radius = length(coord);

                    // Main cross
                    float cross1 = abs(coord.x);
                    float cross2 = abs(coord.y);

                    // Diagonal crosses (rotated by 45 degrees)
                    float diag1 = abs(coord.x + coord.y) * 0.707; // 1/sqrt(2)
                    float diag2 = abs(coord.x - coord.y) * 0.707;

                    if (radius > 0.5) discard;
                    if (cross1 > lineWidth && cross2 > lineWidth &&
                        diag1 > lineWidth && diag2 > lineWidth) discard;
                  }
                }
            `,
            transparent: true,
        });
        return new three.Points(geometry, material);
    };

    /** The line of a trace. The material knows only one length for all dashes, so a pattern of dashes and dots takes several lines. */
    private createLines = (yAxis: type_yAxis, segments: Float32Array): LineSegments2[] => {
        const pattern = linePatterns[yAxis.lineStyle];
        // also for solid lines: without a dash some pixels at the line edges differ
        const { dashes, period } = pattern ?? { dashes: [[0, 1]], period: 1 };
        const plotWidth = this.getPlot().getPlotWidth();
        const plotHeight = this.getPlot().getPlotHeight();
        if (pattern !== undefined) {
            // in pixels, so that the dashes of a steep line are as long as those of a flat one
            segments = segments.map((position, index) => position * (index % 3 === 0 ? plotWidth : plotHeight) / 2);
        }

        const three = lazyThree();
        return dashes.map(([start, length]) => {
            const geometry = new three.LineSegmentsGeometry();
            geometry.setPositions(segments);
            const material = new three.LineMaterial({
                ...createCurveColor(yAxis.lineColor),
                worldUnits: false,
                linewidth: yAxis.lineWidth,
                resolution: new three.Vector2(plotWidth, plotHeight),
                dashed: true,
                dashOffset: -start * yAxis.lineWidth,
                dashSize: length * yAxis.lineWidth,
                gapSize: (period - length) * yAxis.lineWidth,
            });
            const line = new three.LineSegments2(geometry, material);
            if (pattern !== undefined) {
                line.scale.set(2 / plotWidth, 2 / plotHeight, 1);
                line.computeLineDistances();
            }
            return line;
        });
    };
}
