import { Log } from "../../common/Log";
import { snapToGrid } from "../global/snapToGrid";
import { g_flushWidgets } from "../helperWidgets/Root/Root";
import { BaseWidget } from "./BaseWidget/BaseWidget";
import { Group } from "./Group/Group";
import type { WidgetsManager } from "./WidgetsManager";

/**
 * Widget's z direction
 */
type type_zDirection = "forward" | "backward" | "front" | "back";

type type_direction = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** The line of a widget that is aligned or distributed: a fraction of the size away from the start. */
type type_anchor = { start: "left" | "top"; size: "width" | "height"; fraction: 0 | 0.5 | 1 };

const anchors: Record<type_direction, type_anchor> = {
    left: { start: "left", size: "width", fraction: 0 },
    center: { start: "left", size: "width", fraction: 0.5 },
    right: { start: "left", size: "width", fraction: 1 },
    top: { start: "top", size: "height", fraction: 0 },
    middle: { start: "top", size: "height", fraction: 0.5 },
    bottom: { start: "top", size: "height", fraction: 1 },
};

const getAnchorPosition = (widget: BaseWidget, { start, size, fraction }: type_anchor): number => {
    const style = widget.getStyle();
    return style[start] + style[size] * fraction;
};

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

    // --------------------------- selection ---------------------------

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
     * preserved. Updates the sidebar, marks GroupSelection2 for redraw, and optionally
     * flushes once after the batch. Does nothing outside editing mode. Structural widgets
     * are excluded because they are stored outside the base-widget map.
     *
     * @param flush Whether to flush after updating selection and redraw marks.
     */
    selectAllWidgets = (flush: boolean) => {
        // a running display has no selection
        if (!this.getWidgetsManager().isEditing()) return;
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

    // ------------------ position and stacking order ------------------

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

    moveSelectedWidgetsInZ = (direction: type_zDirection, flush: boolean) => {
        if (this.moveWidgetsInZ(this.getSelectedWidgetKeys(), direction, flush)) {
            this.getWidgetsManager().getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        }
    };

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

    // -------------------- arrange selected widgets --------------------

    /** Keep the first and the last widget and put the others between them at equal distances. */
    distributeSelectedWidgets = (direction: type_direction, doFlush: boolean) => {
        const { widgets, followers } = this.getWidgetsToArrange();
        if (widgets.length < 3) {
            Log.debug("Less than 3 widgets selected, no need to distribute.");
            return;
        }
        const anchor = anchors[direction];
        widgets.sort((a, b) => getAnchorPosition(a, anchor) - getAnchorPosition(b, anchor));
        const first = getAnchorPosition(widgets[0], anchor);
        const last = getAnchorPosition(widgets[widgets.length - 1], anchor);
        const step = (last - first) / (widgets.length - 1);
        widgets.forEach((widget, index) => this.moveAnchorTo(widget, anchor, first + step * index, followers.get(widget)));
        this.finishArranging(doFlush);
    };

    /** Align to the outermost edge, or to the average of the centers. */
    alignSelectedWidgets = (direction: type_direction, doFlush: boolean) => {
        const { widgets, followers } = this.getWidgetsToArrange();
        if (widgets.length < 2) {
            Log.debug("Less than 2 widgets selected, no need to align.");
            return;
        }
        const anchor = anchors[direction];
        const positions = widgets.map(widget => getAnchorPosition(widget, anchor));
        let position = positions.reduce((sum, value) => sum + value, 0) / positions.length;
        if (anchor.fraction === 0) {
            position = Math.min(...positions);
        } else if (anchor.fraction === 1) {
            position = Math.max(...positions);
        }
        widgets.forEach(widget => this.moveAnchorTo(widget, anchor, position, followers.get(widget)));
        this.finishArranging(doFlush);
    };

    /** Give the widgets their average size, on the grid if there is one. */
    matchWidgetsSize = (direction: "width" | "height", doFlush: boolean) => {
        const { widgets } = this.getWidgetsToArrange();
        if (widgets.length < 2) {
            Log.debug("Less than 2 widgets selected, no need to match their size.");
            return;
        }
        const canvas = this.getWidgetsManager().getCanvasWidget();
        const gridSize = direction === "width" ? canvas.getXGridSize() : canvas.getYGridSize();
        const average = widgets.reduce((sum, widget) => sum + widget.getStyle()[direction], 0) / widgets.length;
        const size = Math.max(snapToGrid(average, gridSize), gridSize > 1.5 ? gridSize : 1);
        for (const widget of widgets) {
            widget.getStyle()[direction] = size;
            this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
        }
        this.finishArranging(doFlush);
    };

    /**
     * The selected widgets without those on the tabs of a selected Group. A Group is arranged
     * as one box: its widgets follow it, also the ones on closed tabs, and keep their layout.
     *
     * @returns the widgets, and the keys of those that follow a Group. They are found before anything is moved.
     */
    private getWidgetsToArrange = (): { widgets: BaseWidget[], followers: Map<BaseWidget, Set<string>> } => {
        const selectedWidgets = [...this.getWidgetsManager().getGroupSelection2Widget().getWidgets().values()];
        const memberKeys = new Set<string>();
        const followers = new Map<BaseWidget, Set<string>>();
        for (const widget of selectedWidgets) {
            // Groups on top of each other contain each other, the first one stays
            if (widget instanceof Group && !memberKeys.has(widget.getWidgetKey())) {
                const widgetKeys = widget.getWidgetKeysInFrame();
                followers.set(widget, widgetKeys);
                widgetKeys.forEach(widgetKey => memberKeys.add(widgetKey));
            }
        }
        return { widgets: selectedWidgets.filter(widget => !memberKeys.has(widget.getWidgetKey())), followers };
    };

    /** Put the anchor line of a widget (its left edge, its center ...) at a position, in whole pixels as with the mouse. */
    private moveAnchorTo = (widget: BaseWidget, { start, size, fraction }: type_anchor, position: number, followerKeys: ReadonlySet<string> = new Set()) => {
        const style = widget.getStyle();
        const newStart = Math.round(position - style[size] * fraction);
        const distance = newStart - style[start];
        style[start] = newStart;
        this.getWidgetsManager().markForRedraw(widget.getWidgetKey());
        const [dx, dy] = start === "left" ? [distance, 0] : [0, distance];
        followerKeys.forEach(widgetKey => this.getWidgetsManager().getBaseWidget(widgetKey)?.move(dx, dy, false));
    };

    private finishArranging = (doFlush: boolean) => {
        const widgetsManager = this.getWidgetsManager();
        widgetsManager.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        widgetsManager.getGroupSelection2Widget().calcAndSetSidebar(false);
        widgetsManager.markForRedraw("GroupSelection2");
        if (doFlush) {
            g_flushWidgets();
        }
    };

    // ---------------------------- getters ----------------------------

    /**
     * Return the manager used by this editor.
     *
     * @returns The manager supplied to the constructor.
     */
    getWidgetsManager = (): WidgetsManager => {
        return this._widgetsManager;
    };
}
