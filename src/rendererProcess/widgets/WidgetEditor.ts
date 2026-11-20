import { g_widgets1 } from "../global/GlobalVariables";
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
        g_widgets1.updateSidebar(false);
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
     * flush to {@link updateSidebar}; that final update is skipped outside editing mode.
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
        this.updateSidebar(flush);
    };

    // ----------------------- move widgets in z direction ----------------------------

    /**
     * Move requested base widgets through the stacking order, preserving their relative order.
     *
     * Only keys present in the manager's base-widget map are processed. Sorts them
     * by map order, reversing that order for `forward` and `back`, then delegates
     * each move to the widget without flushing. Marks each moved widget for redraw
     * and optionally flushes once after the batch. Missing keys and keys held only
     * by GroupSelection2 are skipped; repeated input keys are processed once.
     *
     * @param widgetKeys Keys of the base widgets to reorder.
     * @param direction `forward` or `backward` moves one level; `front` or `back`
     * moves to the corresponding end of the base-widget stacking order.
     * @param doFlush Whether to flush after processing all matching keys.
     * @throws {Error} If a key selected from the base-widget map no longer resolves
     * to a BaseWidget when processed.
     */
    moveWidgetsInZ = (widgetKeys: string[], direction: type_zDirection, doFlush: boolean): void => {
        let widgetKeysSorted: string[] = [];
        const allWidgetKeys = this.getWidgetsManager().getBaseWidgets().keys();
        for (let widgetKey of allWidgetKeys) {
            if (widgetKeys.includes(widgetKey)) {
                widgetKeysSorted.push(widgetKey);
            }
        }

        // reverse the order for insertion
        if (direction === "forward" || direction === "back") {
            widgetKeysSorted.reverse();
        }

        for (let widgetKey of widgetKeysSorted) {
            const widget = this.getWidgetsManager().getWidget(widgetKey, true);
            if (widget instanceof BaseWidget) {
                // do not flush
                widget.moveInZ(direction, false);
                this.getWidgetsManager().markForRedraw(widgetKey);
            } else {
                const errMsg = `Widget ${widgetKey} is not a BaseWidget. Only BaseWidget can be moved.`;
                throw new Error(errMsg);
            }
        }
        if (doFlush) {
            g_flushWidgets();
        }
    };


    /**
     * Recalculate the sidebar for the current selection while in editing mode.
     *
     * Delegates layout and sidebar updates to GroupSelection2: no selection shows
     * the Canvas sidebar, one selection shows that widget's sidebar, and multiple
     * selections show the group sidebar. Outside editing mode, does nothing.
     *
     * @param doFlush Whether the delegated sidebar update should flush immediately.
     */
    updateSidebar = (doFlush: boolean) => {
        if (this.getWidgetsManager().getRoot().getWindowState().isEditing()) {
            const group = this.getWidgetsManager().getGroupSelection2Widget();
            group.calcAndSetSidebar(doFlush);
        }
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
            widget.simpleSelect(false);
        }
        this.updateSidebar(false);
        // all widgets are in GroupSelection2, only need to update this widget
        this.getWidgetsManager().markForRedraw("GroupSelection2");
        if (flush) {
            g_flushWidgets();
        }
    };
}
