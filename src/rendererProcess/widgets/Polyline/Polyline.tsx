import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { PolylineSidebar } from "./PolylineSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { PolylineSmoother } from "./PolylineSmoother";
import { PolylineRule } from "./PolylineRule";
import { roundCoordinate } from "./roundCoordinate";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { strokeDasharray } from "../strokeDasharray";
import { defaultPolylineTdl, type_Polyline_tdl } from "../../../common/types/type_widget_tdl";

export class Polyline extends BaseWidget {

    _rules: BaseWidgetRules;

    /**
     * normalized relative positions of points inside this widget, the widget's width and height 
     * are used to normalized the value
     * 
     * they are the only representation of points in this class
     * 
     * using this representation, we can easily resize the widget
     */
    _pointsRelativeX: number[] = [];
    _pointsRelativeY: number[] = [];

    selectedPointIndex: number = -1;

    // minimum width or height of the widget
    readonly minSize: number = 5;

    constructor(widgetTdl: type_Polyline_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");

        this._rules = new BaseWidgetRules(this, widgetTdl, PolylineRule);

        const { pointsX, pointsY, keepSize } = widgetTdl;
        const style = this.getStyle();
        if (!keepSize || !(style.width > 0 && style.height > 0)) {
            // resize the widget to contain the line
            style.width = this.calcLineSize(pointsX);
            style.height = this.calcLineSize(pointsY);
        }

        // relative points X and Y
        const maxX = Math.max(...pointsX);
        const maxY = Math.max(...pointsY);
        for (let ii = 0; ii < Math.min(pointsX.length, pointsY.length); ii++) {
            this._pointsRelativeX.push(maxX <= 0 ? 0 : pointsX[ii] / style.width);
            this._pointsRelativeY.push(maxY <= 0 ? 0 : pointsY[ii] / style.height);
        }
    }

    /** The width or height of a widget that is as large as its line. */
    private calcLineSize = (points: number[]): number => {
        return Math.max(...points, this.minSize);
    };

    // ------------------------------ elements ---------------------------------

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
                <div style={this.getElementBodyRawStyle()}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const outline = this._getElementAreaRawOutlineStyle();
        const position = "absolute";
        const overflow = "visible";
        const backgroundColor = this._getElementAreaRawBackgroundStyle();

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    position: position, // we must use absolute
                    overflow: overflow,
                    outline: outline,
                    backgroundColor: backgroundColor,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementLine></this._ElementLine>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementLine = () => {
        const allText = this.getAllText();
        const smootherize = allText["smootherize"];

        if (this.isSelected() === false && g_widgets1.isEditing() === true) {
            this.selectedPointIndex = -1;
        }

        return (
            <svg
                width="100%"
                height="100%"
                x="0"
                y="0"
                style={{
                    overflow: "visible",
                }}
            >
                {/* arrows */}
                <this._ElementArrows></this._ElementArrows>

                {/* line */}
                {smootherize ? (
                    <this._ElementLineSmootherized></this._ElementLineSmootherized>
                ) : (
                    <this._ElementLineSegments></this._ElementLineSegments>
                )}
                {allText["closed"] ? <this._ElementClosedLineArrows></this._ElementClosedLineArrows> : null}

                {this.selectedPointIndex === -1 ?
                    null :
                    this.isSelected() === false ?
                        null :
                        <circle
                            r={this.getAllText()["lineWidth"] + 3}
                            cx={this.calcPolylinePoint(this.selectedPointIndex).split(",")[0]}
                            cy={this.calcPolylinePoint(this.selectedPointIndex).split(",")[1]}
                            fill={"red"} />
                }

            </svg>
        );
    };

    _ElementArrows = () => {
        const widgetKey = this.getWidgetKey();
        const allText = this.getAllText();
        const length = allText["arrowLength"];
        const width = allText["arrowWidth"];
        const { tailRoom, headRoom } = this.fitArrows(this.calcPolylinePoints(), allText["showArrowTail"], allText["showArrowHead"]);

        // the arrowTail marker is at the end of the line, where the head of the arrow is, see _ElementLineSegments
        // refX moves an arrow that is longer than the last part of the line back over the line, its tip stays at the end
        return (
            <defs>
                <marker
                    id={`arrowTail-${widgetKey}`}
                    viewBox={`0 0 ${length} ${width}`}
                    refX={`${length * (1 - headRoom)}`}
                    refY={`${width / 2}`}
                    markerUnits="strokeWidth"
                    markerWidth={`${length}`}
                    markerHeight={`${width}`}
                    orient="auto"
                >
                    <path
                        d={`M 0 0 L ${length} ${width / 2} L 0 ${width} z`}
                        fill={`${this._getElementAreaRawShapeStyle()}`}
                    />
                </marker>
                <marker
                    id={`arrowHead-${widgetKey}`}
                    viewBox={`${-1 * length} ${-1 * width} ${2 * length} ${2 * width}`}
                    refX={`${-1 * length * (1 - tailRoom)}`}
                    refY={`${width / 2}`}
                    markerUnits="strokeWidth"
                    markerWidth={`${2 * length}`}
                    markerHeight={`${2 * width}`}
                    orient="auto"
                >
                    <path
                        d={`M 0 0 L ${-1 * length} ${width / 2} L 0 ${width} z`}
                        fill={`${this._getElementAreaRawShapeStyle()}`}
                    />
                </marker>
            </defs>
        )
    }

    /**
     * when the line is smootherized, it handles closed and non-closed cases
     */
    _ElementLineSmootherized = () => {
        const allText = this.getAllText();
        const widgetKey = this.getWidgetKey();
        const lineClosed = allText["closed"];

        // arrow, see _ElementClosedLineArrows for a closed line
        const showArrowHead = allText["showArrowHead"] && !lineClosed;
        const showArrowTail = allText["showArrowTail"] && !lineClosed;
        const markerEnd = showArrowHead ? `url(#arrowTail-${widgetKey})` : "";
        const markerStart = showArrowTail ? `url(#arrowHead-${widgetKey})` : ""

        // line
        const points = this.generateSmoothPolylinePoints(showArrowTail, showArrowHead);
        const lineWidth = allText["lineWidth"];
        const lineColor = this._getElementAreaRawShapeStyle();
        const dashArray = strokeDasharray(allText["lineStyle"], lineWidth);

        // fill
        const fill = allText["fill"];
        const fillColor = fill ? this._getElementAreaRawFillStyle() : "none";

        return (
            <path
                d={`${points} ${lineClosed ? " z" : ""}`}
                strokeWidth={lineWidth}
                stroke={lineColor}
                strokeDasharray={dashArray}
                markerEnd={markerEnd}
                markerStart={markerStart}
                strokeLinecap={"butt"}
                fill={fillColor}
            />
        )
    }

    /**
     * when the line is not smootherized, it handles closed and non-closed cases
     */
    _ElementLineSegments = () => {
        const allText = this.getAllText();
        const widgetKey = this.getWidgetKey();

        // if the line is closed
        const lineClosed = allText["closed"];

        // arrow, see _ElementClosedLineArrows for a closed line
        const showArrowHead = allText["showArrowHead"] && !lineClosed;
        const showArrowTail = allText["showArrowTail"] && !lineClosed;
        const markerEnd = showArrowHead ? `url(#arrowTail-${widgetKey})` : "";
        const markerStart = showArrowTail ? `url(#arrowHead-${widgetKey})` : "";

        // line
        const points = `${this.generatePolylinePoints(showArrowTail, showArrowHead)}`;
        const lineWidth = allText["lineWidth"];
        const lineColor = this._getElementAreaRawShapeStyle();
        const dashArray = strokeDasharray(allText["lineStyle"], lineWidth);

        // fill
        const fill = allText["fill"];
        const fillColor = fill ? this._getElementAreaRawFillStyle() : "none"

        if (lineClosed) {
            return (
                <polygon
                    points={points}
                    strokeWidth={lineWidth}
                    stroke={lineColor}
                    strokeDasharray={dashArray}
                    markerEnd={markerEnd}
                    markerStart={markerStart}
                    strokeLinecap={"butt"}
                    fill={fillColor}
                ></polygon>
            )
        } else {
            return (
                <polyline
                    points={points}
                    strokeWidth={lineWidth}
                    stroke={lineColor}
                    strokeDasharray={dashArray}
                    markerEnd={markerEnd}
                    markerStart={markerStart}
                    strokeLinecap={"butt"}
                    fill={fillColor}
                ></polyline>
            )
        }
    }

    /**
     * The arrows of a closed line point to its first and its last point, as those of an open line. They belong to an
     * open line that is not visible, because the browser would draw both of them at the first point of a closed one.
     */
    _ElementClosedLineArrows = () => {
        const { lineWidth, smootherize, showArrowHead, showArrowTail } = this.getAllText();
        if (!showArrowHead && !showArrowTail) {
            return null;
        }
        const widgetKey = this.getWidgetKey();
        const points = smootherize
            ? this.generateSmoothPolylinePoints(showArrowTail, showArrowHead)
            : `M ${this.generatePolylinePoints(showArrowTail, showArrowHead)}`;

        return (
            <path
                d={points}
                strokeWidth={lineWidth}
                stroke="none"
                fill="none"
                markerEnd={showArrowHead ? `url(#arrowTail-${widgetKey})` : ""}
                markerStart={showArrowTail ? `url(#arrowHead-${widgetKey})` : ""}
            />
        );
    }

    // -------------------- helper functions ----------------

    /**
     * calculate one point coordinate (in unit of px) inside the widget
     */
    calcPolylinePoint = (ii: number): string => {
        const allStyle = this.getAllStyle();
        const width = allStyle["width"];
        const height = allStyle["height"];

        return `${width * this.getPointsRelativeX()[ii]},${height * this.getPointsRelativeY()[ii]}`;
    };

    /**
     * calculate the coordinates (in unit of px) of all points inside the widget
     */
    calcPolylinePoints = (): [number, number][] => {
        const allStyle = this.getAllStyle();
        const width = allStyle["width"];
        const height = allStyle["height"];
        const pointsX = this.getPointsRelativeX();
        const pointsY = this.getPointsRelativeY();
        const result: [number, number][] = [];

        for (let ii = 0; ii < pointsX.length; ii++) {
            const x = width * pointsX[ii];
            const y = height * pointsY[ii];
            result.push([x, y]);
        }
        return result;
    };

    /**
     * Move the ends of the line towards their neighbors, so that the arrows fit in the original line.
     *
     * If the arrow is longer than the last part of the line, a little of this part stays: the browser takes the
     * direction of the arrow from it.
     *
     * @returns the points, and which part of the arrow at the first and at the last point has room between the old and
     *          the new end of the line, 1 is the whole arrow
     */
    private fitArrows = (points: [number, number][], showArrowTail: boolean, showArrowHead: boolean): { points: [number, number][]; tailRoom: number; headRoom: number } => {
        const result = points.map((point): [number, number] => [point[0], point[1]]);
        const arrowLength = this.getAllText()["arrowLength"] * this.getAllText()["lineWidth"];
        if (!(arrowLength > 0) || (!showArrowTail && !showArrowHead)) {
            return { points: result, tailRoom: 1, headRoom: 1 };
        }

        // a point that is there twice has no direction
        const distance = ([x0, y0]: [number, number], [x1, y1]: [number, number]) => Math.hypot(x1 - x0, y1 - y0);
        while (showArrowTail && result.length > 2 && distance(result[0], result[1]) === 0) {
            result.shift();
        }
        while (showArrowHead && result.length > 2 && distance(result[result.length - 1], result[result.length - 2]) === 0) {
            result.pop();
        }
        if (result.length < 2) {
            return { points: result, tailRoom: 1, headRoom: 1 };
        }

        const last = result.length - 1;
        // both arrows of a line with two points share it
        const numArrows = last === 1 && showArrowTail && showArrowHead ? 2 : 1;
        const original = [...result];
        const moveEnd = (end: number, neighbor: number): number => {
            const [x, y] = original[end];
            const [neighborX, neighborY] = original[neighbor];
            const length = distance(original[end], original[neighbor]);
            if (length === 0) {
                return 1;
            }
            const room = Math.min(1, 0.99 * length / numArrows / arrowLength);
            const ratio = room * arrowLength / length;
            result[end] = [x + (neighborX - x) * ratio, y + (neighborY - y) * ratio];
            return room;
        };
        return {
            points: result,
            tailRoom: showArrowTail ? moveEnd(0, 1) : 1,
            headRoom: showArrowHead ? moveEnd(last, last - 1) : 1,
        };
    };

    /**
     * generate a long string that contains the X and Y coordinates of all points
     * 
     * the coordinates are the pixel locations inside the widget
     */
    generatePolylinePoints = (showArrowTail: boolean = false, showArrowHead: boolean = false): string => {
        const { points } = this.fitArrows(this.calcPolylinePoints(), showArrowTail, showArrowHead);
        let result = "";

        for (const [x, y] of points) {
            result = `${result} ${x},${y}`;
        }

        return result;
    };

    /**
     * generate the path of a smooth curve through all points
     * 
     * the coordinates are the pixel locations inside the widget
     */
    generateSmoothPolylinePoints = (showArrowTail: boolean = false, showArrowHead: boolean = false): string => {
        const pointsX = [];
        const pointsY = [];
        const { points } = this.fitArrows(this.calcPolylinePoints(), showArrowTail, showArrowHead);
        for (const [x, y] of points) {
            pointsX.push(x);
            pointsY.push(y);
        }
        return PolylineSmoother.smooth(pointsX, pointsY);
    };

    /**
     * A rotated line turns around the center of the widget. An edit that has changed the size has moved this center, so
     * move the widget to where the untouched points are again at their old place on the screen.
     *
     * @param oldStyle the place and size before the edit
     */
    keepPointsOnScreen = (oldStyle: Record<string, any>) => {
        const style = this.getStyle();
        const angle = GlobalMethods.parseCSSAngle(style["transform"]) * Math.PI / 180;
        if (angle === 0) {
            return;
        }
        const dx = style["left"] + style["width"] / 2 - oldStyle["left"] - oldStyle["width"] / 2;
        const dy = style["top"] + style["height"] / 2 - oldStyle["top"] - oldStyle["height"] / 2;
        // where the center goes in the directions of the rotated line
        const [rotatedDx, rotatedDy] = [dx * Math.cos(angle) - dy * Math.sin(angle), dx * Math.sin(angle) + dy * Math.cos(angle)];
        style["left"] = roundCoordinate(style["left"] + rotatedDx - dx);
        style["top"] = roundCoordinate(style["top"] + rotatedDy - dy);
    };

    /**
     * add a new point, the new points are described by global X and Y
     * 
     * the widget's top, left, width and height is changed if the new point is beyond the current widget
     * 
     * the relative normalized coordinates of points are changed if the widget's width or height is changed
     */
    updateWidgetAddPoint = (pointGlobalX: number, pointGlobalY: number, recordHistory: boolean = false) => {

        if (!g_widgets1.isEditing()) {
            return;
        }

        const style = this.getStyle();
        const oldStyle = { ...style };
        const pointX = pointGlobalX - style["left"];
        const pointY = pointGlobalY - style["top"];
        const width = style["width"];
        const height = style["height"];
        // x, resize the widget 
        if (pointX > width) {
            // if new point is on right side of widget
            const newWidth = pointX;
            this.getStyle()["width"] = newWidth;
            const ratio = width / newWidth;
            for (let ii = 0; ii < this.getPointsRelativeX().length; ii++) {
                this.getPointsRelativeX()[ii] = this.getPointsRelativeX()[ii] * ratio;
            }
            this.getPointsRelativeX().push(1);
        } else if (pointX < 0) {
            // if new point is on left side of widget
            this.getStyle()["left"] = this.getStyle()["left"] + pointX;
            // the widget ends at the line, it can have been larger only because of its minimum size
            const newWidth = Math.max(width * Math.max(0, ...this.getPointsRelativeX()) - pointX, this.minSize);
            this.getStyle()["width"] = newWidth;
            for (let ii = 0; ii < this.getPointsRelativeX().length; ii++) {
                this.getPointsRelativeX()[ii] = (this.getPointsRelativeX()[ii] * width - pointX) / newWidth;
            }
            this.getPointsRelativeX().push(0);
        } else {
            // new point is inside the widget
            this.getPointsRelativeX().push(pointX / width);
        }

        // y
        if (pointY > height) {
            const newHeight = pointY;
            this.getStyle()["height"] = newHeight;
            const ratio = height / newHeight;
            for (let ii = 0; ii < this.getPointsRelativeY().length; ii++) {
                this.getPointsRelativeY()[ii] = this.getPointsRelativeY()[ii] * ratio;
            }
            this.getPointsRelativeY().push(1);
        } else if (pointY < 0) {
            this.getStyle()["top"] = this.getStyle()["top"] + pointY;
            const newHeight = Math.max(height * Math.max(0, ...this.getPointsRelativeY()) - pointY, this.minSize);
            this.getStyle()["height"] = newHeight;
            for (let ii = 0; ii < this.getPointsRelativeY().length; ii++) {
                this.getPointsRelativeY()[ii] = (this.getPointsRelativeY()[ii] * height - pointY) / newHeight;
            }
            this.getPointsRelativeY().push(0);
        } else {
            this.getPointsRelativeY().push(pointY / height);
        }
        this.keepPointsOnScreen(oldStyle);

        // history
        if (recordHistory) {
            const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
            history.registerAction();
            // the line can have another position and size now
            g_widgets1.updateSidebar(false);
        }

        // flush this widget
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");

        g_flushWidgets();
    };

    /**
     * delete a point, this point is provided by index in the table
     * 
     * widget's left, top, width, and height may be changed if the point was at widget boundary
     * 
     * the relative normalized coordinates of points are changed if the widget's width or height is changed
     */
    updateWidgetRemovePoint = (index: number | undefined = undefined, recordHistory: boolean = false) => {

        if (!g_widgets1.isEditing()) {
            return;
        }

        // remove the last point
        if (index === undefined) {
            index = this.getPointsRelativeX().length - 1;
        }

        // index beyond range
        if (index < 0 || index >= this.getPointsRelativeX().length) {
            return;
        }

        const style = this.getStyle();
        const oldStyle = { ...style };
        const width = style["width"];
        const height = style["height"];
        const left = style["left"];
        const top = style["top"];
        const pointRelativeX = this.getPointsRelativeX()[index];
        const pointRelativeY = this.getPointsRelativeY()[index];
        this.getPointsRelativeX().splice(index, 1);
        this.getPointsRelativeY().splice(index, 1);

        // without a point left there is nothing to fit the widget to
        const hasPoints = this.getPointsRelativeX().length > 0;

        if (hasPoints && pointRelativeX >= 0.999999) {
            let newWidth = width * Math.max(...this.getPointsRelativeX());
            if (newWidth < this.minSize) {
                newWidth = this.minSize;
            }
            this.getStyle()["width"] = newWidth;
            const ratio = width / newWidth;
            for (let ii = 0; ii < this.getPointsRelativeX().length; ii++) {
                this.getPointsRelativeX()[ii] = this.getPointsRelativeX()[ii] * ratio;
            }
        } else if (hasPoints && pointRelativeX <= 0.000001) {
            let newWidth = width * (1 - Math.min(...this.getPointsRelativeX()));
            if (newWidth < this.minSize) {
                newWidth = this.minSize;
            }

            const newLeft = left + Math.min(...this.getPointsRelativeX()) * width;
            this.getStyle()["width"] = newWidth;
            this.getStyle()["left"] = newLeft;
            const minRelativeX = Math.min(...this.getPointsRelativeX());
            for (let ii = 0; ii < this.getPointsRelativeX().length; ii++) {
                this.getPointsRelativeX()[ii] = ((this.getPointsRelativeX()[ii] - minRelativeX) * width) / newWidth;
            }
        }

        if (hasPoints && pointRelativeY >= 0.999999) {
            let newHeight = height * Math.max(...this.getPointsRelativeY());
            if (newHeight < this.minSize) {
                newHeight = this.minSize;
            }

            this.getStyle()["height"] = newHeight;
            const ratio = height / newHeight;
            for (let ii = 0; ii < this.getPointsRelativeY().length; ii++) {
                this.getPointsRelativeY()[ii] = this.getPointsRelativeY()[ii] * ratio;
            }
        } else if (hasPoints && pointRelativeY <= 0.000001) {
            let newHeight = height * (1 - Math.min(...this.getPointsRelativeY()));
            if (newHeight < this.minSize) {
                newHeight = this.minSize;
            }
            const newTop = top + Math.min(...this.getPointsRelativeY()) * height;
            this.getStyle()["height"] = newHeight;
            this.getStyle()["top"] = newTop;
            const minRelativeY = Math.min(...this.getPointsRelativeY());

            for (let ii = 0; ii < this.getPointsRelativeY().length; ii++) {
                this.getPointsRelativeY()[ii] = ((this.getPointsRelativeY()[ii] - minRelativeY) * height) / newHeight;
            }
        }
        this.keepPointsOnScreen(oldStyle);

        if (recordHistory) {
            const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
            history.registerAction();
            // the line can have another position and size now
            g_widgets1.updateSidebar(false);
        }

        // flush this widget
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");

        g_flushWidgets();
    };

    // ---------------------- tdl ---------------------------

    static generateDefaultTdl = (): type_Polyline_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultPolylineTdl["type"]);
        return structuredClone({
            ...defaultPolylineTdl,
            widgetKey: widgetKey,
        })
    };

    generateDefaultTdl: () => any = Polyline.generateDefaultTdl;

    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        result["pointsX"] = [];
        result["pointsY"] = [];

        const width = this.getStyle()["width"];
        const height = this.getStyle()["height"];
        for (let ii = 0; ii < this.getPointsRelativeX().length; ii++) {
            result["pointsX"].push(roundCoordinate(width * this.getPointsRelativeX()[ii]));
            result["pointsY"].push(roundCoordinate(height * this.getPointsRelativeY()[ii]));
        }
        // A rotated line turns around the center of the widget. The line would move when it is opened again, if the
        // widget had another size then.
        const isLineSize = (size: number, points: number[]) => Math.abs(size - this.calcLineSize(points)) < 1e-3;
        if (!isLineSize(width, result["pointsX"]) || !isLineSize(height, result["pointsY"])) {
            result["keepSize"] = true;
        }
        return result;
    }

    // --------------------- getters -------------------------

    getPointsRelativeX = (): number[] => {
        return this._pointsRelativeX;
    };

    getPointsRelativeY = (): number[] => {
        return this._pointsRelativeY;
    };

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new PolylineSidebar(this);
        }
    }
}
