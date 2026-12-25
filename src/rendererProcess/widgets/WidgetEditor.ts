import { Log } from "../../common/Log";
import { g_flushWidgets } from "../helperWidgets/Root/Root";
import { BaseWidget } from "./BaseWidget/BaseWidget";
import type { WidgetsManager } from "./WidgetsManager";

/**
 * Widget's z direction
 */
export type type_zDirection = "forward" | "backward" | "front" | "back";


/**
 * Apply selection, position, stacking-order, and sidebar edits for a display.
 *
 * Uses the associated {@link WidgetsManager} to locate widgets and schedule
 * redraws. Operations batch per-widget changes before any requested flush.
 * Sidebar updates are restricted to editing mode; other operations document
 * their own selection and lookup behavior.
 */
export class WidgetEditor {
    private readonly _widgetsManager: WidgetsManager;

    /**
     * Create an editor backed by the supplied widget registry.
     *
     * @param widgetsManager Manager used for widget lookup, selection, and window state.
     */
    constructor(widgetsManager: WidgetsManager) {
        this._widgetsManager = widgetsManager;
    }


    /**
     * Deselect every widget currently held by GroupSelection2.
     *
     * Each widget clears its outline and returns to the base widgets through
     * `simpleDeselect(false)`. After all widgets are processed, updates the sidebar
     * and marks GroupSelection2 for redraw so the selection box disappears on the
     * next flush. Sidebar and redraw updates also occur when the selection is empty.
     *
     * @param flush Whether to flush immediately when the flush function is available.
     */
    deselectAllWidgets = (flush: boolean): void => {
        const widgetsManager = this.getWidgetsManager();
        // (1) deselect each selected widget: remove its outline and move it
        //     from GroupSelection2 back to the base widgets
        const group = widgetsManager.getGroupSelection2Widget();

        for (let widget of group.getWidgets().values()) {
            widget.simpleDeselect(false);
        }
        // (2) update the sidebar, and redraw GroupSelection2 so that the
        //     selection box disappears
        widgetsManager.getWidgetsSidebar().updateSidebar(false);
        widgetsManager.markForRedraw("GroupSelection2");
        // (3) flush now if asked
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }
    };

    /**
     * Return the manager used by this editor.
     *
     * @returns The manager supplied to the constructor.
     */
    getWidgetsManager = (): WidgetsManager => {
        return this._widgetsManager;
    };


    /**
     * Translate the requested base widgets by the same horizontal and vertical offsets.
     *
     * Looks up selected and unselected widgets and ignores missing or structural
     * widgets. Each base widget moves without an individual flush. Afterwards,
     * marks GroupSelection2 for redraw and delegates sidebar updates and the optional
     * flush to WidgetsSidebar.updateSidebar; that final update is skipped outside editing mode.
     *
     * @param widgetKeys Keys to process in order; repeated keys move a widget repeatedly.
     * @param dx Horizontal displacement in pixels.
     * @param dy Vertical displacement in pixels.
     * @param flush Whether the sidebar update should flush while in editing mode.
     */
    moveWidgetsInXY = (widgetKeys: string[], dx: number, dy: number, flush: boolean) => {
        for (let widgetKey of widgetKeys) {
            const widget = this.getWidgetsManager().getWidget(widgetKey, true);
            if (widget instanceof BaseWidget) {
                widget.move(dx, dy, false);
            }
        }
        this.getWidgetsManager().markForRedraw("GroupSelection2");
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(flush);
    };

    // ----------------------- move widgets in z direction ----------------------------

    /**
     * Reorder the base map once, retaining undefined slots for selected widgets.
     * Moving past the edge must never reverse adjacent selected layers.
     */
    moveWidgetsInZ = (widgetKeys: string[], direction: type_zDirection, doFlush: boolean): boolean => {
        const manager = this.getWidgetsManager();
        const widgets = manager.getBaseWidgets();
        const selected = new Set(widgetKeys);
        const before = [...widgets.keys()];
        let after: string[];
        if (direction === "front" || direction === "back") {
            const moved = before.filter(key => selected.has(key));
            const rest = before.filter(key => !selected.has(key));
            after = direction === "front" ? [...rest, ...moved] : [...moved, ...rest];
        } else {
            after = [...before];
            const step = direction === "forward" ? 1 : -1;
            const start = step === 1 ? after.length - 2 : 1;
            for (let i = start; i >= 0 && i < after.length; i -= step) {
                const next = i + step;
                if (selected.has(after[i]) && !selected.has(after[next])) {
                    [after[i], after[next]] = [after[next], after[i]];
                }
            }
        }
        if (after.every((key, i) => key === before[i])) return false;
        for (const [index, key] of after.entries()) {
            const widget = widgets.get(key);
            widgets.delete(key);
            widgets.set(key, widget);
            if (before[index] !== key) manager.markForRedraw(key);
        }
        manager.markForRedraw("GroupSelection2");
        if (doFlush) g_flushWidgets();
        return true;
    };

    /**
     * Return the keys currently stored in GroupSelection2.
     *
     * @returns A new array in selection-map order, empty when no widgets are selected.
     * Changing the returned array does not change the selection.
     */
    getSelectedWidgetKeys = (): string[] => {
        const group = this.getWidgetsManager().getGroupSelection2Widget();
        return group.getWidgetKeys();
    };


    /**
     * Select every base widget currently present in the manager's base-widget map.
     *
     * Each widget is selected without an individual flush; existing selections are
     * preserved. Updates the sidebar while in editing mode, marks GroupSelection2
     * for redraw, and optionally flushes once after the batch. Structural widgets
     * are excluded because they are stored outside the base-widget map.
     *
     * @param flush Whether to flush after updating selection and redraw marks.
     */
    selectAllWidgets = (flush: boolean) => {
        for (let [, widget] of this.getWidgetsManager().getBaseWidgets()) {
            widget?.simpleSelect(false);
        }
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(false);
        // all widgets are in GroupSelection2, only need to update this widget
        this.getWidgetsManager().markForRedraw("GroupSelection2");
        if (flush) {
            g_flushWidgets();
        }
    };

    moveSelectedWidgetsInZ = (direction: type_zDirection, flush: boolean) => {
        if (this.moveWidgetsInZ(this.getSelectedWidgetKeys(), direction, flush)) {
            this.getWidgetsManager().getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        }
    };

    // ----------------- arrange selected widgets --------------------


    /**
     *
     */
    distributeSelectedWidgets = (direction: "left" | "center" | "right" | "top" | "middle" | "bottom", doFlush: boolean) => {
        const group = this.getWidgetsManager().getGroupSelection2Widget();
        let centerMin = 10000;
        let centerMax = -10000;
        let leftMin = 10000;
        let leftMax = -10000;
        let rightMin = 10000;
        let rightMax = -10000;
        let topMin = 10000;
        let topMax = -10000;
        let middleMin = 10000;
        let middleMax = -10000;
        let bottomMin = 10000;
        let bottomMax = -10000;

        let count = 0;

        for (const widget of [...group.getWidgets().values()]) {
            const left = widget.getStyle()["left"];
            const top = widget.getStyle()["top"];
            const right = widget.getStyle()["left"] + widget.getStyle()["width"];
            const bottom = widget.getStyle()["top"] + widget.getStyle()["height"];
            const center = (left + right) / 2;
            const middle = (top + bottom) / 2;
            leftMin = Math.min(leftMin, left);
            leftMax = Math.max(leftMax, left);
            centerMin = Math.min(centerMin, center);
            centerMax = Math.max(centerMax, center);
            rightMin = Math.min(rightMin, right);
            rightMax = Math.max(rightMax, right);
            topMin = Math.min(topMin, top);
            topMax = Math.max(topMax, top);
            middleMin = Math.min(middleMin, middle);
            middleMax = Math.max(middleMax, middle);
            bottomMin = Math.min(bottomMin, bottom);
            bottomMax = Math.max(bottomMax, bottom);
            count++;
        }

        if (count < 3) {
            Log.debug("Less than 3 widgets selected, no need to distribute.");
            return;
        }

        const dLeft = (leftMax - leftMin) / (count - 1);
        const dCenter = (centerMax - centerMin) / (count - 1);
        const dRight = (rightMax - rightMin) / (count - 1);
        const dTop = (topMax - topMin) / (count - 1);
        const dMiddle = (middleMax - middleMin) / (count - 1);
        const dBottom = (bottomMax - bottomMin) / (count - 1);

        if (direction === "left") {
            const sortedWidgets = [...group.getWidgets().values()].sort((a: BaseWidget, b: BaseWidget) => {
                const leftA = a.getStyle()["left"];
                const leftB = b.getStyle()["left"];
                return leftA - leftB;
            });
            for (let ii = 0; ii < sortedWidgets.length; ii++) {
                const widget = sortedWidgets[ii];
                widget.getStyle()["left"] = leftMin + dLeft * ii;
                this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
            }
        } else if (direction === "center") {
            const sortedWidgets = [...group.getWidgets().values()].sort((a: BaseWidget, b: BaseWidget) => {
                const centerA = a.getStyle()["left"] + a.getStyle()["width"] / 2;
                const centerB = b.getStyle()["left"] + b.getStyle()["width"] / 2;
                return centerA - centerB;
            });
            for (let ii = 0; ii < sortedWidgets.length; ii++) {
                const widget = sortedWidgets[ii];
                widget.getStyle()["left"] = centerMin + dCenter * ii - widget.getStyle()["width"] / 2;
                this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
            }
        } else if (direction === "right") {
            const sortedWidgets = [...group.getWidgets().values()].sort((a: BaseWidget, b: BaseWidget) => {
                const rightA = a.getStyle()["left"] + a.getStyle()["width"];
                const rightB = b.getStyle()["left"] + b.getStyle()["width"];
                return rightA - rightB;
            });
            for (let ii = 0; ii < sortedWidgets.length; ii++) {
                const widget = sortedWidgets[ii];
                widget.getStyle()["left"] = rightMin + dRight * ii - widget.getStyle()["width"];
                this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
            }
        } else if (direction === "top") {
            const sortedWidgets = [...group.getWidgets().values()].sort((a: BaseWidget, b: BaseWidget) => {
                const topA = a.getStyle()["top"];
                const topB = b.getStyle()["top"];
                return topA - topB;
            });
            for (let ii = 0; ii < sortedWidgets.length; ii++) {
                const widget = sortedWidgets[ii];
                widget.getStyle()["top"] = topMin + dTop * ii;
                this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
            }
        } else if (direction === "middle") {
            const sortedWidgets = [...group.getWidgets().values()].sort((a: BaseWidget, b: BaseWidget) => {
                const middleA = a.getStyle()["top"] + a.getStyle()["height"] / 2;
                const middleB = b.getStyle()["top"] + b.getStyle()["height"] / 2;
                return middleA - middleB;
            });
            for (let ii = 0; ii < sortedWidgets.length; ii++) {
                const widget = sortedWidgets[ii];
                widget.getStyle()["top"] = middleMin + dMiddle * ii - widget.getStyle()["height"] / 2;
                this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
            }
        } else if (direction === "bottom") {
            const sortedWidgets = [...group.getWidgets().values()].sort((a: BaseWidget, b: BaseWidget) => {
                const bottomA = a.getStyle()["top"] + a.getStyle()["height"];
                const bottomB = b.getStyle()["top"] + b.getStyle()["height"];
                return bottomA - bottomB;
            });
            for (let ii = 0; ii < sortedWidgets.length; ii++) {
                const widget = sortedWidgets[ii];
                widget.getStyle()["top"] = bottomMin + dBottom * ii - widget.getStyle()["height"];
                this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
            }
        }

        const history = this.getWidgetsManager().getRoot().getDisplayWindowClient().getActionHistory();
        history.registerAction();

        group.calcAndSetSidebar(false);
        this.getWidgetsManager().markForRedraw("GroupSelection2");
        if (doFlush) {
            g_flushWidgets();
        }
    };

    alignSelectedWidgets = (direction: "left" | "center" | "right" | "top" | "middle" | "bottom", doFlush: boolean) => {
        const group = this.getWidgetsManager().getGroupSelection2Widget();
        let left0 = 10000;
        let top0 = 10000;
        let right0 = -10000;
        let bottom0 = -10000;
        let center0 = 0;
        let middle0 = 0;

        let count = 0;
        // find dimensions
        for (const widget of [...group.getWidgets().values()]) {
            if (widget instanceof BaseWidget) {
                const left = widget.getStyle()["left"];
                const top = widget.getStyle()["top"];
                const right = widget.getStyle()["left"] + widget.getStyle()["width"];
                const bottom = widget.getStyle()["top"] + widget.getStyle()["height"];
                const center = (left + right) / 2;
                const middle = (top + bottom) / 2;
                left0 = Math.min(left0, left);
                top0 = Math.min(top0, top);
                right0 = Math.max(right0, right);
                bottom0 = Math.max(bottom0, bottom);
                center0 = center0 + center;
                middle0 = middle0 + middle;
                count++;
            }
        }

        if (count < 2) {
            Log.debug("Less than 2 widgets selected, no need to align.");
            return;
        }

        center0 = center0 / count;
        middle0 = middle0 / count;
        for (const widget of [...group.getWidgets().values()]) {
            if (widget instanceof BaseWidget) {
                if (direction === "left") {
                    widget.getStyle()["left"] = left0;
                } else if (direction === "center") {
                    widget.getStyle()["left"] = center0 - widget.getStyle()["width"] / 2;
                } else if (direction === "right") {
                    widget.getStyle()["left"] = right0 - widget.getStyle()["width"];
                } else if (direction === "top") {
                    widget.getStyle()["top"] = top0;
                } else if (direction === "middle") {
                    widget.getStyle()["top"] = middle0 - widget.getStyle()["height"] / 2;
                } else if (direction === "bottom") {
                    widget.getStyle()["top"] = bottom0 - widget.getStyle()["height"];
                }
            }
            this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
        }
        const history = this.getWidgetsManager().getRoot().getDisplayWindowClient().getActionHistory();
        history.registerAction();

        group.calcAndSetSidebar(false);
        this.getWidgetsManager().markForRedraw("GroupSelection2");
        if (doFlush) {
            g_flushWidgets();
        }
    };

    matchWidgetsSize = (direction: "width" | "height", doFlush: boolean) => {
        const group = this.getWidgetsManager().getGroupSelection2Widget();

        let width0 = 0;
        let height0 = 0;

        let count = 0;
        for (const widget of [...group.getWidgets().values()]) {
            if (widget instanceof BaseWidget) {
                width0 = width0 + widget.getStyle()["width"];
                height0 = height0 + widget.getStyle()["height"];
                count++;
            }
        }

        if (count < 2) {
            Log.debug("Less than 3 widgets selected, no need to align.");
            return;
        }

        const canvas = this.getWidgetsManager().getCanvasWidget();
        const xGridSize = canvas.getXGridSize();
        const yGridSize = canvas.getYGridSize();
        width0 = Math.round(width0 / count / xGridSize) * xGridSize;
        height0 = Math.round(height0 / count / yGridSize) * yGridSize;

        for (const widget of [...group.getWidgets().values()]) {
            if (widget instanceof BaseWidget) {
                if (direction === "width") {
                    widget.getStyle()["width"] = width0;
                } else if (direction === "height") {
                    widget.getStyle()["height"] = height0;
                }
            }
            this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
        }
        const history = this.getWidgetsManager().getRoot().getDisplayWindowClient().getActionHistory();
        history.registerAction();

        group.calcAndSetSidebar(false);
        this.getWidgetsManager().markForRedraw("GroupSelection2");
        if (doFlush) {
            g_flushWidgets();
        }
    };

}
