/**
 * ROI (Region of Interest) overlay for the Image widget.
 *
 * Each ROI is stored in **image-pixel coordinates** and rendered as a
 * CSS-positioned rectangle overlay on the three.js canvas.
 * As in areaDetector, Y counts from the first data row, which is drawn at the top.
 * The Y axis of the plot counts from the bottom.
 * The overlay automatically tracks with pan/zoom because screen positions
 * are recomputed from the current view range (`imageInfo`) on every render.
 *
 * Interactions:
 * - **Move**: mouseDown on the ROI interior -> drag to reposition
 * - **Resize**: mouseDown on an edge handle -> drag to resize
 * - On mouseUp the image-pixel positions/sizes that have changed are written to
 *   their EPICS PVs (x, y, width, height) defined in `regionsOfInterest`.
 * - Only the left button drags, and only while all PVs of the region have a value.
 *   While one of them has none, the border of the box is dotted.
 */
import * as React from "react";
import type { ImagePlot } from "./ImagePlot";
import { Channel_ACCESS_RIGHTS, stripIaDeclaration } from "../../../common/Epics";
import { g_widgets1 } from "../../global/GlobalVariables";
import { undoRotationOfMovement } from "../../global/PlotHelpers";
import { type_Image_roi } from "../../../common/types/type_widget_tdl";

/** Screen pixels for each edge resize hit-area. */
const HANDLE_THICKNESS = 6;

/** Minimum ROI dimension in image pixels. */
const MIN_ROI_SIZE = 1;

/**
 * Position and size of a region of interest in image pixels, as in its PVs: X and Y are the distance
 * of the left and the top edge from the first column and the first row of the image.
 */
type type_RoiBox = { x: number, y: number, w: number, h: number };

/** Y is undefined as long as the box is at its default position, near the bottom of the image. */
type type_ShownRoiBox = Omit<type_RoiBox, "y"> & { y: number | undefined };

/**
 * What a mouse movement of (dx, dy) image pixels does to the box, for each handle.
 * Y increases downwards. The edge opposite to the dragged one does not move.
 */
const dragHandles: Record<"move" | "top" | "right" | "bottom" | "left", (box: type_RoiBox, dx: number, dy: number) => type_RoiBox> = {
    move: (box, dx, dy) => ({ ...box, x: box.x + dx, y: box.y + dy }),
    top: (box, _dx, dy) => {
        const h = Math.max(MIN_ROI_SIZE, box.h - dy);
        return { ...box, y: box.y + box.h - h, h };
    },
    right: (box, dx) => ({ ...box, w: Math.max(MIN_ROI_SIZE, box.w + dx) }),
    bottom: (box, _dx, dy) => ({ ...box, h: Math.max(MIN_ROI_SIZE, box.h + dy) }),
    left: (box, dx) => {
        const w = Math.max(MIN_ROI_SIZE, box.w - dx);
        return { ...box, x: box.x + box.w - w, w };
    },
};

const isLeftButtonDown = (event: MouseEvent) => (event.buttons & 1) !== 0;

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
     * ROIs currently being dragged (move or resize), with the function that stops the drag.
     * `updateRoisFromPvs()` skips these so that incoming PV values
     * (which haven't been updated yet — PVs are written on mouseUp)
     * don't overwrite the in-progress drag position.
     */
    private drags: Map<number, () => void> = new Map();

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
     * Coordinates in image-pixel space:
     * - `x` : left edge   (X increases rightward)
     * - `y` : top edge    (Y increases downward, starting at the first data row)
     * - `w` : width
     * - `h` : height
     */
    private _ElementRoi = ({
        index,
        roiData,
    }: {
        index: number;
        roiData: type_Image_roi;
    }) => {
        const plot = this.getPlot();

        // -- state: image-pixel coordinates --
        // Seeded from PV values when available; otherwise use sensible defaults
        // so the ROI box is always visible.  Each ROI is offset by its index
        // so multiple ROIs with no PV values don't stack on top of each other.
        const DEFAULT_WH = 50;
        const DEFAULT_XY = 20 + index * (DEFAULT_WH + 10);
        const [shownBox, setBox] = React.useState<type_ShownRoiBox>(() => {
            return this.readRoiBox(roiData, { x: DEFAULT_XY, y: undefined, w: DEFAULT_WH, h: DEFAULT_WH });
        });

        // Register the state setter so updateRoisFromPvs() can push
        // PV-driven updates into this component.
        React.useEffect(() => {
            this.roiUpdaters.set(index, setBox);
            // a value may have arrived since the box was rendered
            this.updateRoiFromPvs(roiData, setBox);
            return () => {
                this.roiUpdaters.delete(index);
                this.drags.get(index)?.();
            };
        }, [index]);

        const info = plot.getImageInfo();
        const { xMin, xMax, yMin, yMax } = plot.getShownRange();
        const plotW = plot.getPlotWidth();
        const plotH = plot.getPlotHeight();
        const xRange = xMax - xMin;
        const yRange = yMax - yMin;

        if (xRange <= 0 || yRange <= 0 || plotW <= 0 || plotH <= 0) {
            return null;
        }

        // where the first data row begins on the Y axis of the plot
        const imageTop = info.imageHeight * info.yBinning;
        const box: type_RoiBox = { ...shownBox, y: shownBox.y ?? imageTop - DEFAULT_XY - shownBox.h };

        // image-pixel -> screen-pixel CSS values
        const screenLeft = ((box.x - xMin) / xRange) * plotW;
        const screenTop = ((yMax - imageTop + box.y) / yRange) * plotH;
        const screenWidth = (box.w / xRange) * plotW;
        const screenHeight = (box.h / yRange) * plotH;

        const borderColor = roiData.color || "yellow";
        // a box with a default or an old value must not look like the region that the detector uses
        const borderStyle = this.hasRoiValues(roiData) ? "solid" : "dotted";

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
            this.drags.get(index)?.();

            const start = this.readRoiBox(roiData, box);
            let current = start;
            // how far the mouse is from where the drag began, in image pixels
            let [movedX, movedY] = [0, 0];
            // The distance comes from these positions and not from event.movementX, which is in screen pixels: in a
            // zoomed window these are not the pixels of the plot.
            let { clientX, clientY } = event;
            const onMove = (ev: MouseEvent) => {
                if (!isLeftButtonDown(ev)) {
                    // the window did not notice that the button was released, nobody has seen this position
                    cancel();
                    return;
                }
                const [dx, dy] = undoRotationOfMovement(ev.clientX - clientX, ev.clientY - clientY, plot.getMainWidget().getStyle().transform);
                ({ clientX, clientY } = ev);
                // the wheel can zoom the image during the drag
                const range = plot.getShownRange();
                movedX += dx / plot.getPlotWidth() * (range.xMax - range.xMin);
                movedY += dy / plot.getPlotHeight() * (range.yMax - range.yMin);
                current = dragHandles[handle](start, movedX, movedY);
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
            this.drags.set(index, stop);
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
    private readRoiBox = <T extends type_ShownRoiBox>(roi: type_Image_roi, fallback: T) => {
        const y: number | T["y"] = this.readRoiPvValue(roi.yPv) ?? fallback.y;
        return {
            x: this.readRoiPvValue(roi.xPv) ?? fallback.x,
            y: y,
            w: Math.max(MIN_ROI_SIZE, this.readRoiPvValue(roi.widthPv) ?? fallback.w),
            h: Math.max(MIN_ROI_SIZE, this.readRoiPvValue(roi.heightPv) ?? fallback.h),
        };
    };

    /** Whether each PV that is configured for this region has a value. One whose name is not valid never has. */
    private hasRoiValues = (roi: type_Image_roi): boolean => {
        const { expandRoiPvName } = this.getPlot().getMainWidget();
        return [roi.xPv, roi.yPv, roi.widthPv, roi.heightPv]
            .every((pvName) => expandRoiPvName(pvName).trim() === "" || this.readRoiPvValue(pvName) !== undefined);
    };

    /**
     * Write the positions/sizes that a drag has changed to their PVs, in whole image pixels. The size is the
     * distance of the rounded edges, so that rounding does not move the edge opposite to the dragged one.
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
        const [x, y] = [Math.round(after.x), Math.round(after.y)];
        addChange(roi.xPv, before.x, after.x, x);
        addChange(roi.yPv, before.y, after.y, y);
        addChange(roi.widthPv, before.w, after.w, Math.round(after.x + after.w) - x);
        addChange(roi.heightPv, before.h, after.h, Math.round(after.y + after.h) - y);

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
            if (roi !== undefined && !this.drags.has(index)) {
                this.updateRoiFromPvs(roi, setBox);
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
