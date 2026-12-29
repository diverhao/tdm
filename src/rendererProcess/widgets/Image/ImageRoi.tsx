/**
 * ROI (Region of Interest) overlay for the Image widget.
 *
 * An ROI spans [x, x + width] and [y, y + height] in axis units.
 * The screen edges corresponding to these endpoints depend on the direction
 * of each axis. The same signed spans are used for drawing and dragging.
 *
 * Interactions:
 * - **Move**: mouseDown on the ROI interior -> drag to reposition
 * - **Resize**: mouseDown on an edge handle -> drag to resize
 * - On mouseUp the positions/sizes in axis units that have changed are written to
 *   their EPICS PVs (x, y, width, height) defined in `regionsOfInterest`.
 * - Only the left button drags, and only while all PVs of the region have a value.
 *   While one of them has none, the border of the box is dotted.
 */
import * as React from "react";
import type { ImagePlot } from "./ImagePlot";
import { Channel_ACCESS_RIGHTS, stripIaDeclaration } from "../../../common/Epics";
import { g_widgets1 } from "../../global/GlobalVariables";
import { hasIntegerType } from "../../channel/signedIntegerSize";
import { undoRotationOfMovement } from "../../global/PlotHelpers";
import { type_Image_roi } from "../../../common/types/type_widget_tdl";

/** Screen pixels for each edge resize hit-area. */
const HANDLE_THICKNESS = 6;

/**
 * X and Y are the lower numeric endpoints, also when an axis is reversed.
 */
type type_RoiBox = { x: number, y: number, w: number, h: number };

/** A number is undefined as long as neither its PV nor a drag has given it, see calcDefaultBox(). */
type type_ShownRoiBox = { [name in keyof type_RoiBox]: number | undefined };

/**
 * Changes in axis units, after mapping the screen handle to its numeric edge. The edge opposite to the dragged one does not move.
 */
const dragHandles: Record<"move" | "top" | "right" | "bottom" | "left", (box: type_RoiBox, dx: number, dy: number, step: { x: number, y: number }) => type_RoiBox> = {
    move: (box, dx, dy) => ({ ...box, x: box.x + dx, y: box.y + dy }),
    top: (box, _dx, dy, step) => {
        const h = Math.max(step.y, box.h - dy);
        // Subtract the sizes first so an unchanged edge has exactly zero displacement.
        return { ...box, y: box.y + (box.h - h), h };
    },
    right: (box, dx, _dy, step) => ({ ...box, w: Math.max(step.x, box.w + dx) }),
    bottom: (box, _dx, dy, step) => ({ ...box, h: Math.max(step.y, box.h + dy) }),
    left: (box, dx, _dy, step) => {
        const w = Math.max(step.x, box.w - dx);
        return { ...box, x: box.x + (box.w - w), w };
    },
};

const isLeftButtonDown = (event: MouseEvent) => (event.buttons & 1) !== 0;

/**
 * The position and the size to write for one direction, X or Y. A PV that only holds whole numbers gets one, and the edge
 * opposite to the dragged one does not move.
 *
 * @param before position and size at the beginning of the drag
 * @param after position and size at its end
 * @param isWhole whether the PV of the position and the one of the size only hold whole numbers
 * @param minSize the smallest size if this one does not need to be whole
 */
const roundRange = (before: [number, number], after: [number, number], isWhole: [boolean, boolean], minSize: number): [number, number] => {
    const [start, size] = after;
    const end = start + size;
    const isStartDragged = start !== before[0] && size !== before[1];
    const [isWholeStart, isWholeSize] = isWhole;
    if (isWholeStart && isWholeSize) {
        return [Math.round(start), Math.round(end) - Math.round(start)];
    }
    if (isWholeSize) {
        const wholeSize = Math.max(1, Math.round(size));
        return [isStartDragged ? end - wholeSize : start, wholeSize];
    }
    if (isWholeStart) {
        const wholeStart = isStartDragged ? Math.min(Math.round(start), Math.floor(end - minSize)) : Math.round(start);
        return [wholeStart, isStartDragged ? end - wholeStart : size];
    }
    return after;
};

export class ImageRoi {
    private readonly _plot: ImagePlot;

    /**
     * Registry of per-ROI state updaters.  Each `_ElementRoi` registers
     * its React state setter here on mount and unregisters on unmount.
     * Called by `updateRoisFromPvs()` to push PV-driven changes into
     * the overlay boxes.
     */
    roiUpdaters: Map<number, React.Dispatch<React.SetStateAction<type_ShownRoiBox>>> = new Map();

    /**
     * Incoming values leave a drag in progress, but a disconnect cancels it.
     * Unmounting only needs to remove the listeners.
     */
    private readonly drags = new Map<number, { stop: () => void; cancel: () => void }>();

    constructor(plot: ImagePlot) {
        this._plot = plot;
    }

    // ---------------------- elements ----------------------

    /**
     * Renders all ROI overlays for the image plot.
     * Positioned as an absolute overlay on top of the three.js canvas.
     */
    ElementRois = () => {
        const rois = this.getPlot().getMainWidget().getRegionsOfInterest();
        if (rois.length === 0 || g_widgets1.isEditing()) {
            return null;
        }

        return (
            <div
                style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    pointerEvents: "none",
                    overflow: "hidden",
                    zIndex: 1,
                }}
            >
                {rois.map((roi: type_Image_roi, index: number) => (
                    <this._ElementRoi
                        key={index}
                        index={index}
                        roiData={roi}
                    />
                ))}
            </div>
        );
    };

    /**
     * A single ROI rectangle overlaid on the image.
     *
     * Coordinates and sizes use the same units as the ticks.
     */
    private _ElementRoi = ({
        index,
        roiData,
    }: {
        index: number;
        roiData: type_Image_roi;
    }) => {
        const plot = this.getPlot();

        // -- state: axis coordinates --
        // What has no PV value is at a default place in the image, see calcDefaultBox().
        const [shownBox, setBox] = React.useState<type_ShownRoiBox>(() => {
            return this.readRoiBox(roiData, { x: undefined, y: undefined, w: undefined, h: undefined });
        });

        // Register the state setter so updateRoisFromPvs() can push
        // PV-driven updates into this component.
        React.useEffect(() => {
            this.roiUpdaters.set(index, setBox);
            // a value may have arrived since the box was rendered
            this.updateRoiFromPvs(roiData, setBox);
            return () => {
                this.roiUpdaters.delete(index);
                this.drags.get(index)?.stop();
            };
        }, [index]);

        // A channel can signal a disconnect without sending another sample.
        const hasValues = this.hasRoiValues(roiData);
        React.useEffect(() => {
            if (!hasValues) {
                this.drags.get(index)?.cancel();
            }
        }, [hasValues, index]);

        const { left, right, top, bottom } = plot.getViewAxes();
        const xRange = right - left;
        const yRange = bottom - top;
        const plotW = plot.getPlotWidth();
        const plotH = plot.getPlotHeight();
        if (xRange === 0 || yRange === 0 || plotW <= 0 || plotH <= 0) {
            return null;
        }

        const box = this.calcDefaultBox(index, shownBox);
        const screenLeft = (box.x + (xRange < 0 ? box.w : 0) - left) / xRange * plotW;
        const screenTop = (box.y + (yRange < 0 ? box.h : 0) - top) / yRange * plotH;
        const screenWidth = Math.abs(box.w / xRange) * plotW;
        const screenHeight = Math.abs(box.h / yRange) * plotH;

        const borderColor = roiData.color || "yellow";
        // a box with a default or an old value must not look like the region that the detector uses
        const borderStyle = hasValues ? "solid" : "dotted";

        const startDrag = (event: React.MouseEvent, handle: keyof typeof dragHandles) => {
            // the other buttons are for the widget, for example to open the context menu
            if (event.button !== 0) {
                return;
            }
            event.stopPropagation();
            event.preventDefault();
            // the box is still at its default position, it must not get into the PVs
            if (!this.hasRoiValues(roiData)) {
                return;
            }

            // the mouse button may have been released where the window did not notice it
            this.drags.get(index)?.stop();

            // Select the numeric edge once. On an upward Y axis the top handle changes the high endpoint.
            if (xRange < 0) {
                if (handle === "left") handle = "right";
                else if (handle === "right") handle = "left";
            }
            if (yRange < 0) {
                if (handle === "top") handle = "bottom";
                else if (handle === "bottom") handle = "top";
            }
            const start = this.readRoiBox(roiData, box);
            let current = start;
            // how far the mouse is from where the drag began, in axis units
            let [movedX, movedY] = [0, 0];
            // The distance comes from these positions and not from event.movementX, which is in screen pixels: in a
            // zoomed window these are not the pixels of the plot.
            let { clientX, clientY } = event;
            const onMove = (ev: MouseEvent) => {
                if (!isLeftButtonDown(ev) || !this.hasRoiValues(roiData)) {
                    // The window missed a release, or the drag has lost one of its values.
                    cancel();
                    return;
                }
                const [dx, dy] = undoRotationOfMovement(ev.clientX - clientX, ev.clientY - clientY, plot.getMainWidget().getStyle().transform);
                ({ clientX, clientY } = ev);
                // the wheel can zoom the image during the drag
                const view = plot.getViewAxes();
                movedX += dx / plot.getPlotWidth() * (view.right - view.left);
                movedY += dy / plot.getPlotHeight() * (view.bottom - view.top);
                current = dragHandles[handle](start, movedX, movedY, this.getMinRoiSize(roiData));
                setBox(current);
            };
            const stop = () => {
                this.drags.delete(index);
                window.removeEventListener("mousemove", onMove);
                window.removeEventListener("mouseup", onUp);
            };
            const cancel = () => {
                stop();
                setBox(start);
                this.updateRoiFromPvs(roiData, setBox);
            };
            const onUp = (ev: MouseEvent) => {
                if (isLeftButtonDown(ev)) {
                    // another button was released, the drag goes on
                    return;
                }
                // A PV may have disconnected during the drag. The values belong together, so none of them is written then.
                if (ev.button !== 0 || !this.hasRoiValues(roiData)) {
                    cancel();
                    return;
                }
                stop();
                this.writeRoiBox(roiData, start, current);
                // the PVs may refuse the values, then the box goes back to the place that they have
                plot.getMainWidget().addSchedule(setTimeout(this.updateRoisFromPvs, 500));
            };
            this.drags.set(index, { stop, cancel });
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
        };

        return (
            <div
                style={{
                    position: "absolute",
                    left: screenLeft,
                    top: screenTop,
                    width: screenWidth,
                    height: screenHeight,
                    pointerEvents: "none",
                }}
            >
                {/* Visible border */}
                <div
                    style={{
                        position: "absolute",
                        inset: 0,
                        border: `2px ${borderStyle} ${borderColor}`,
                        boxSizing: "border-box",
                        pointerEvents: "none",
                    }}
                />

                {/* Move handle (interior) */}
                <div
                    style={{
                        position: "absolute",
                        top: HANDLE_THICKNESS / 2,
                        left: HANDLE_THICKNESS / 2,
                        right: HANDLE_THICKNESS / 2,
                        bottom: HANDLE_THICKNESS / 2,
                        cursor: "move",
                        pointerEvents: "auto",
                    }}
                    onMouseDown={(event) => startDrag(event, "move")}
                />

                {/* Top resize handle */}
                <div
                    style={{
                        position: "absolute",
                        top: -HANDLE_THICKNESS / 2,
                        left: HANDLE_THICKNESS / 2,
                        right: HANDLE_THICKNESS / 2,
                        height: HANDLE_THICKNESS,
                        cursor: "ns-resize",
                        pointerEvents: "auto",
                    }}
                    onMouseDown={(event) => startDrag(event, "top")}
                />

                {/* Bottom resize handle */}
                <div
                    style={{
                        position: "absolute",
                        bottom: -HANDLE_THICKNESS / 2,
                        left: HANDLE_THICKNESS / 2,
                        right: HANDLE_THICKNESS / 2,
                        height: HANDLE_THICKNESS,
                        cursor: "ns-resize",
                        pointerEvents: "auto",
                    }}
                    onMouseDown={(event) => startDrag(event, "bottom")}
                />

                {/* Left resize handle */}
                <div
                    style={{
                        position: "absolute",
                        left: -HANDLE_THICKNESS / 2,
                        top: HANDLE_THICKNESS / 2,
                        bottom: HANDLE_THICKNESS / 2,
                        width: HANDLE_THICKNESS,
                        cursor: "ew-resize",
                        pointerEvents: "auto",
                    }}
                    onMouseDown={(event) => startDrag(event, "left")}
                />

                {/* Right resize handle */}
                <div
                    style={{
                        position: "absolute",
                        right: -HANDLE_THICKNESS / 2,
                        top: HANDLE_THICKNESS / 2,
                        bottom: HANDLE_THICKNESS / 2,
                        width: HANDLE_THICKNESS,
                        cursor: "ew-resize",
                        pointerEvents: "auto",
                    }}
                    onMouseDown={(event) => startDrag(event, "right")}
                />
            </div>
        );
    };

    // ---------------------- helpers ----------------------

    /**
     * Name of a ROI PV with all macros expanded, `undefined` if it is empty or not a valid channel name.
     * Inside an Embedded Display or a Repeater only the widget knows all macros.
     */
    private resolvePvName = (pvName: string): string | undefined => {
        const name = this.getPlot().getMainWidget().expandRoiPvName(pvName);
        return g_widgets1.getChannelsManager().keyFor(name) === undefined ? undefined : name;
    };

    /**
     * Read the current numeric value of a ROI PV.
     * Returns `undefined` when the PV name is empty or the channel
     * is not yet available.
     */
    readRoiPvValue = (pvName: string): number | undefined => {
        const name = this.resolvePvName(pvName);
        if (name === undefined) {
            return undefined;
        }
        // it has no value while the PV is not connected, a drag must not start from an old one
        const val = g_widgets1.getChannelsManager().getWidgetValue(name, true);
        if (typeof val === "number") {
            return Number.isFinite(val) ? val : undefined;
        }
        // Fallback: the initial value in the name of an internal PV  (e.g. "loc://roi_x=42")
        const declaration = name.slice(stripIaDeclaration(name).length);
        const parsed = parseFloat(declaration.slice(declaration.lastIndexOf("=") + 1));
        return isNaN(parsed) ? undefined : parsed;
    };

    /** The box with the present PV values, and the values of `fallback` where a PV has none. */
    private readRoiBox = <T extends type_RoiBox | type_ShownRoiBox>(roi: type_Image_roi, fallback: T) => {
        const min = this.getMinRoiSize(roi);
        const atLeast = (min: number, size: number | undefined) => size === undefined ? undefined : Math.max(min, size);
        return {
            x: this.readRoiPvValue(roi.xPv) ?? fallback.x,
            y: this.readRoiPvValue(roi.yPv) ?? fallback.y,
            w: atLeast(min.x, this.readRoiPvValue(roi.widthPv) ?? fallback.w),
            h: atLeast(min.y, this.readRoiPvValue(roi.heightPv) ?? fallback.h),
        } as T;
    };

    /**
     * Fill in what neither a PV nor a drag has given: the box is near the top left corner of the image, where the window of
     * an old file begins. Each region has another place, so that they do not lie on top of each other.
     */
    private calcDefaultBox = (index: number, { x, y, w, h }: type_ShownRoiBox): type_RoiBox => {
        const { left, right, top, bottom } = this.getPlot().getFrameAxes();
        const { imageWidth, imageHeight, xBinning, yBinning } = this.getPlot().getImageInfo();
        // in detector pixels
        const size = 50;
        const distance = 20 + index * (size + 10);
        const [pixelX, pixelY] = [Math.abs(right - left) / (imageWidth * xBinning), Math.abs(bottom - top) / (imageHeight * yBinning)];
        const [width, height] = [w ?? size * pixelX, h ?? size * pixelY];
        return {
            // the box begins at its lower numbers, also on an axis that goes the other way
            x: x ?? (left < right ? left + distance * pixelX : left - distance * pixelX - width),
            y: y ?? (top < bottom ? top + distance * pixelY : top - distance * pixelY - height),
            w: width,
            h: height,
        };
    };

    /** Whether this PV gets a whole number: always where an axis unit is not larger than a pixel, otherwise if it has no other ones. */
    private isWholePv = (pvName: string, axisStep: number): boolean => {
        const name = this.resolvePvName(pvName);
        const channel = name === undefined ? undefined : g_widgets1.getChannelsManager().findChannel(name);
        return axisStep >= 1 || (channel !== undefined && hasIntegerType(channel));
    };

    /** The smallest width and height of a region in axis units */
    private getMinRoiSize = (roi: type_Image_roi) => {
        const { x, y } = this.getPlot().getAxisSteps();
        return { x: this.isWholePv(roi.widthPv, x) ? 1 : x, y: this.isWholePv(roi.heightPv, y) ? 1 : y };
    };

    /** Whether each PV that is configured for this region has a value. One whose name is not valid never has. */
    private hasRoiValues = (roi: type_Image_roi): boolean => {
        const { expandRoiPvName } = this.getPlot().getMainWidget();
        return [roi.xPv, roi.yPv, roi.widthPv, roi.heightPv]
            .every((pvName) => expandRoiPvName(pvName).trim() === "" || this.readRoiPvValue(pvName) !== undefined);
    };

    /**
     * Write the changed positions and sizes in axis units, see roundRange().
     *
     * If one of these PVs cannot be written, none is: a new position with the old size is a region that nobody chose.
     */
    private writeRoiBox = (roi: type_Image_roi, before: type_RoiBox, after: type_RoiBox) => {
        const channelsManager = g_widgets1.getChannelsManager();
        const changes: [string, number][] = [];
        const addChange = (pvName: string, oldValue: number, newValue: number, rounded: number) => {
            const name = this.resolvePvName(pvName);
            // a drag of less than half an image pixel does not change the PV
            if (newValue !== oldValue && rounded !== oldValue && name !== undefined) {
                changes.push([name, rounded]);
            }
        };
        const step = this.getPlot().getAxisSteps();
        const [x, w] = roundRange([before.x, before.w], [after.x, after.w], [this.isWholePv(roi.xPv, step.x), this.isWholePv(roi.widthPv, step.x)], step.x);
        const [y, h] = roundRange([before.y, before.h], [after.y, after.h], [this.isWholePv(roi.yPv, step.y), this.isWholePv(roi.heightPv, step.y)], step.y);
        addChange(roi.xPv, before.x, after.x, x);
        addChange(roi.yPv, before.y, after.y, y);
        addChange(roi.widthPv, before.w, after.w, w);
        addChange(roi.heightPv, before.h, after.h, h);

        const canWrite = ([name, value]: [string, number]) => {
            const accessRight = channelsManager.getAccessRight(name);
            return accessRight !== Channel_ACCESS_RIGHTS.READ_ONLY && accessRight !== Channel_ACCESS_RIGHTS.NO_ACCESS
                && channelsManager.findInputProblem(name, value) === undefined;
        };
        if (changes.every(canWrite)) {
            changes.forEach(([name, value]) => void channelsManager.put(name, value));
        }
    };

    /**
     * Read the current PV values for every registered ROI and push them
     * into the React state so the overlay boxes stay in sync with
     * externally-updated PVs.
     */
    updateRoisFromPvs = () => {
        const rois = this.getPlot().getMainWidget().getRegionsOfInterest();
        for (const [index, setBox] of this.roiUpdaters) {
            const roi = rois[index];
            if (roi === undefined) {
                continue;
            }
            const drag = this.drags.get(index);
            if (drag === undefined) {
                this.updateRoiFromPvs(roi, setBox);
            } else if (!this.hasRoiValues(roi)) {
                // A connection can return with different limits or units before mouseup.
                drag.cancel();
            }
        }
    };

    private updateRoiFromPvs = (roi: type_Image_roi, setBox: React.Dispatch<React.SetStateAction<type_ShownRoiBox>>) => {
        setBox((box) => {
            const newBox = this.readRoiBox(roi, box);
            const unchanged = newBox.x === box.x && newBox.y === box.y && newBox.w === box.w && newBox.h === box.h;
            return unchanged ? box : newBox;
        });
    };

    // ------------------- getters --------------------

    getPlot = () => this._plot;
}
