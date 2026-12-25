import { Canvas } from "../helperWidgets/Canvas/Canvas";
import { GroupSelection2 } from "../helperWidgets/GroupSelection/GroupSelection2";
import { MouseSelectionRegion } from "../helperWidgets/MouseSelectionRegion/MouseSelectionRegion";
import { Root } from "../helperWidgets/Root/Root";
import { BaseWidget } from "../widgets/BaseWidget/BaseWidget";
import { type_base_widget_tdl, type_base_widget_type_name, type_Canvas_tdl, type_GroupSelection2_tdl, type_MouseSelectionRegion_tdl } from "../../common/types/type_widget_tdl";
import { type_widget, WidgetCreator } from "./WidgetCreator";
import { WidgetEditor } from "./WidgetEditor";
import { WidgetsSidebar } from "./WidgetsSidebar";
import { rendererWindowState } from "../windows/DisplayWindow/WindowState";
import { UtilityWindows } from "./UtilityWindows";
import { Repeater } from "./Repeater/Repeater";


/**
 * Own the widget registry and pending redraw marks for one display window.
 *
 * Canvas, GroupSelection2, and the optional mouse selection region have dedicated
 * slots. Base widgets are looked up in the base-widget map and, when requested,
 * in GroupSelection2. Creation and removal are delegated to {@link WidgetCreator};
 * selection and editing operations are handled by {@link WidgetEditor}; the
 * sidebar is tracked by {@link WidgetsSidebar}; utility windows are opened by
 * {@link UtilityWindows}.
 */
export class WidgetsManager {

    private readonly _root: Root;
    private readonly _widgetCreator: WidgetCreator;
    private readonly _widgetEditor: WidgetEditor;
    private readonly _widgetsSidebar: WidgetsSidebar;
    private readonly _utilityWindows: UtilityWindows;

    // structural widgets: bottom up Canvas, GroupSelection2, and MouseSelectionRegion
    // the base widgets are between Canvas and GroupSelection2
    private _canvasWidget: Canvas;
    private _mouseSelectionRegionWidget: MouseSelectionRegion | undefined = undefined;
    private _groupSelection2Widget: GroupSelection2;

    // regular visible widgets, they are derived widgets from BaseWidget
    // Keep a slot for each selected widget and suspended repeater template.
    private readonly _baseWidgets = new Map<string, BaseWidget | undefined>();

    // keys of the widgets waiting to be redrawn on the next flush; see "redraw marks" below
    private _widgetsToRedraw: Set<string> = new Set();

    /**
     * Create a widget manager with default structural widgets and empty registries.
     *
     * Creates the associated widget factory, editor, sidebar helper and utility-window
     * opener. The mouse selection region remains absent until a selection drag creates it.
     *
     * @param root Display root used to access window state and channel management.
     */
    constructor(root: Root, canvasTdl: type_Canvas_tdl = Canvas.generateDefaultTdl()) {
        this._root = root;
        this._widgetCreator = new WidgetCreator(this);
        this._widgetEditor = new WidgetEditor(this);
        this._widgetsSidebar = new WidgetsSidebar(this);
        this._utilityWindows = new UtilityWindows(this);
        this._canvasWidget = this.createCanvasWidget(canvasTdl, false);
        this._groupSelection2Widget = this.createGroupSelection2Widget(this.createGroupSelection2WidgetDefaultTdl(), false);
    }

    /**
     * Return the display root associated with this manager.
     *
     * @returns The root supplied to the constructor.
     */
    getRoot = (): Root => {
        return this._root;
    };

    /**
     * Return the helper responsible for creating and removing widgets.
     *
     * @returns The shared widget factory for this manager.
     */
    getWidgetCreator = (): WidgetCreator => {
        return this._widgetCreator;
    };

    /**
     * Return the helper responsible for selection and widget editing.
     *
     * @returns The shared widget editor for this manager.
     */
    getWidgetEditor = (): WidgetEditor => {
        return this._widgetEditor;
    };

    /**
     * Return the helper that tracks and updates the sidebar.
     *
     * @returns The shared sidebar helper for this manager.
     */
    getWidgetsSidebar = (): WidgetsSidebar => {
        return this._widgetsSidebar;
    };

    /**
     * Return the helper that opens utility windows (Probe, PV Table, etc.).
     *
     * @returns The shared utility-window opener for this manager.
     */
    getUtilityWindows = (): UtilityWindows => {
        return this._utilityWindows;
    };

    // --------------------- widget creation and removal --------------------

    /**
     * Generate a base widget's default TDL at the requested position and size.
     *
     * @see WidgetCreator.createBaseWidgetDefaultTdl
     */
    createBaseWidgetDefaultTdl = (widgetTypeName: type_base_widget_type_name, x: number, y: number, width: number, height: number): type_base_widget_tdl => {
        return this.getWidgetCreator().createBaseWidgetDefaultTdl(widgetTypeName, x, y, width, height);
    };

    /**
     * Generate the Canvas's default TDL.
     *
     * @see WidgetCreator.createCanvasWidgetDefaultTdl
     */
    createCanvasWidgetDefaultTdl = (): type_Canvas_tdl => {
        return this.getWidgetCreator().createCanvasWidgetDefaultTdl();
    };

    /**
     * Generate the mouse selection region's default TDL at the requested point.
     *
     * @see WidgetCreator.createMouseSelectionRegionWidgetDefaultTdl
     */
    createMouseSelectionRegionWidgetDefaultTdl = (x: number, y: number): type_MouseSelectionRegion_tdl => {
        return this.getWidgetCreator().createMouseSelectionRegionWidgetDefaultTdl(x, y);
    };

    /**
     * Generate the group selection widget's default TDL.
     *
     * @see WidgetCreator.createGroupSelection2WidgetDefaultTdl
     */
    createGroupSelection2WidgetDefaultTdl = (): type_GroupSelection2_tdl => {
        return this.getWidgetCreator().createGroupSelection2WidgetDefaultTdl();
    };

    /**
     * Build and register a base widget, then flush if requested.
     *
     * @see WidgetCreator.createBaseWidget
     */
    createBaseWidget = (widgetTdl: type_base_widget_tdl, flush: boolean): BaseWidget => {
        return this.getWidgetCreator().createBaseWidget(widgetTdl, flush);
    };

    /**
     * Build and register the Canvas, then flush if requested.
     *
     * @see WidgetCreator.createCanvasWidget
     */
    createCanvasWidget = (widgetTdl: type_Canvas_tdl, flush: boolean): Canvas => {
        return this.getWidgetCreator().createCanvasWidget(widgetTdl, flush);
    };

    /**
     * Build and register a mouse selection region, then flush if requested.
     *
     * @see WidgetCreator.createMouseSelectionRegionWidget
     */
    createMouseSelectionRegionWidget = (widgetTdl: type_MouseSelectionRegion_tdl, flush: boolean): MouseSelectionRegion => {
        return this.getWidgetCreator().createMouseSelectionRegionWidget(widgetTdl, flush);
    };

    /**
     * Build and register the group selection widget, then flush if requested.
     *
     * @see WidgetCreator.createGroupSelection2Widget
     */
    createGroupSelection2Widget = (widgetTdl: type_GroupSelection2_tdl, flush: boolean): GroupSelection2 => {
        return this.getWidgetCreator().createGroupSelection2Widget(widgetTdl, flush);
    };

    /**
     * Remove a base widget, release its channels, and optionally flush.
     *
     * @see WidgetCreator.removeBaseWidget
     */
    removeBaseWidget = (widgetKey: string, flush: boolean): void => {
        this.getWidgetCreator().removeBaseWidget(widgetKey, flush);
    };

    /**
     * Remove the drag-selection region and flush its removal.
     *
     * @see WidgetCreator.removeMouseSelectionRegion
     */
    removeMouseSelectionRegion = (): void => {
        this.getWidgetCreator().removeMouseSelectionRegion();
    };

    // --------------------- widget editing --------------------

    /**
     * Deselect all widgets, update the sidebar, and optionally flush.
     *
     * @see WidgetEditor.deselectAllWidgets
     */
    deselectAllWidgets = (flush: boolean): void => {
        this.getWidgetEditor().deselectAllWidgets(flush);
    };

    /**
     * Check whether this display has a widget with the given key.
     *
     * Looks in all four places widgets are kept: Canvas, GroupSelection2,
     * MouseSelectionRegion (only exists while a drag is in progress) and the
     * base widgets, including selected base widgets held by GroupSelection2.
     *
     * @param widgetKey the widget's key, e.g. `"Canvas"` or `"TextUpdate_…"`
     * @returns `true` if a widget with this key exists
     */
    hasWidget = (widgetKey: string): boolean => {
        return this.getWidget(widgetKey, true) !== undefined;
    };

    /**
     * Find a widget by its key.
     *
     * Looks at Canvas, GroupSelection2, MouseSelectionRegion and the base
     * widgets. Selected base widgets are held by GroupSelection2 instead of the
     * base widgets map, so they are only found when `includeSelectedWidgets`
     * is `true`.
     *
     * @param widgetKey the widget's key, e.g. `"Canvas"` or `"TextUpdate_…"`
     * @param includeSelectedWidgets also look among the selected widgets held
     * by GroupSelection2
     * @returns the widget, or `undefined` if there is none with this key
     */
    getWidget = (widgetKey: string, includeSelectedWidgets: boolean = false): type_widget | undefined => {
        if (widgetKey === this.getCanvasWidget().getWidgetKey()) {
            return this.getCanvasWidget();
        }
        if (widgetKey === this.getGroupSelection2Widget().getWidgetKey()) {
            return this.getGroupSelection2Widget();
        }
        if (widgetKey === this.getMouseSelectionRegionWidget()?.getWidgetKey()) {
            return this.getMouseSelectionRegionWidget();
        }
        return this.getBaseWidgets().get(widgetKey)
            ?? (includeSelectedWidgets ? this.getGroupSelection2Widget().getWidget(widgetKey) : undefined);
    };

    /**
     * Get the base widgets that are not currently selected, keyed by widget key.
     *
     * Selected base widgets are held by GroupSelection2 instead, so they are
     * represented by an undefined slot. Use {@link getWidget} with `includeSelectedWidgets` to
     * find a widget either way.
     *
     * This is the live map, not a copy: changing it changes the manager's state.
     *
     * @returns The mutable map of unselected base widgets, keyed by widget key.
     */
    getBaseWidgets = (): Map<string, BaseWidget | undefined> => {
        return this._baseWidgets;
    };

    getBaseWidget = (key: string): BaseWidget | undefined => {
        return this.getBaseWidgets().get(key) ?? this.getGroupSelection2Widget().getWidget(key);
    };

    /** Look up a required widget, including a selected widget. */
    getWidget2 = (key: string): type_widget => {
        const widget = this.getWidget(key, true);
        if (!widget) {
            throw new Error(`Cannot find widget ${key}`);
        }
        return widget;
    };

    /** Rendering snapshot. Selected widgets render through GroupSelection2. */
    getWidgets = (): ReadonlyMap<string, type_widget | undefined> => {
        const widgets = new Map<string, type_widget | undefined>();
        widgets.set("Canvas", this.getCanvasWidget());
        for (const [key, widget] of this.getBaseWidgets()) {
            widgets.set(key, widget);
        }
        widgets.set("GroupSelection2", this.getGroupSelection2Widget());
        const selection = this.getMouseSelectionRegionWidget();
        if (selection) {
            widgets.set(selection.getWidgetKey(), selection);
        }
        return widgets;
    };

    /** Inspect active widgets, including the selected ones, in display order. */
    getWidgets2 = (): Map<string, type_widget> => {
        const widgets = new Map<string, type_widget>();
        for (const [key, item] of this.getWidgets()) {
            const widget = item ?? this.getGroupSelection2Widget().getWidget(key);
            if (widget) widgets.set(key, widget);
        }
        return widgets;
    };

    /** Serialize a repeater's source widgets in their original slots, even during operation. */
    getWidgetsForSave = () => {
        const widgets = new Map<string, BaseWidget | Canvas>([["Canvas", this.getCanvasWidget()]]);
        const templates = new Map<string, BaseWidget>();
        const generated = new Set<string>();
        for (const widget of this._baseWidgets.values()) {
            if (!(widget instanceof Repeater)) continue;
            for (const template of widget.getTemplateWidgets()) templates.set(template.getWidgetKey(), template);
            for (const key of widget.getDynamicWidgetKeys()) generated.add(key);
        }
        for (const key of this._baseWidgets.keys()) {
            if (generated.has(key)) continue;
            const widget = templates.get(key) ?? this.getBaseWidget(key);
            if (widget && !widget.getEmbeddedDisplayWidgetKey()) widgets.set(key, widget);
        }
        return widgets;
    };

    // ----------------- structural widgets ---------------------

    /**
     * Return the Canvas stored for this display.
     *
     * @returns The live Canvas instance; it is not copied.
     */
    getCanvasWidget = (): Canvas => {
        return this._canvasWidget;
    };

    /**
     * Replace the display's Canvas reference.
     *
     * Only changes the stored reference; the caller handles redraw scheduling.
     *
     * @param widget Canvas instance to store.
     */
    setCanvasWidget = (widget: Canvas): void => {
        this._canvasWidget = widget;
    };

    /**
     * Get the mouse selection region, the dashed box drawn while dragging to
     * select widgets.
     *
     * @returns the widget, or `undefined` when no drag is in progress
     */
    getMouseSelectionRegionWidget = (): MouseSelectionRegion | undefined => {
        return this._mouseSelectionRegionWidget;
    };

    /**
     * Set or clear the display's drag-selection region.
     *
     * Only changes the stored reference; the caller handles listener cleanup and redraws.
     *
     * @param widget Selection region to store, or `undefined` to clear it.
     */
    setMouseSelectionRegionWidget = (widget: MouseSelectionRegion | undefined): void => {
        this._mouseSelectionRegionWidget = widget;
    };

    /**
     * Return the selection container stored for this display.
     *
     * @returns The live GroupSelection2 instance containing the selected widgets.
     */
    getGroupSelection2Widget = (): GroupSelection2 => {
        return this._groupSelection2Widget;
    };

    /**
     * Replace the display's selection container.
     *
     * Only changes the stored reference; it does not transfer the previous selection
     * or schedule a redraw.
     *
     * @param widget GroupSelection2 instance to store.
     */
    setGroupSelection2Widget = (widget: GroupSelection2): void => {
        this._groupSelection2Widget = widget;
    };

    // ------------------------- redraw marks ------------------------------
    //
    // A widget is redrawn on the next flush (g_flushWidgets()) only if it is
    // marked. Lifecycle:
    //   (1) something changes the widget      -> markForRedraw(key)
    //   (2) flush; each widget checks itself  -> isMarkedForRedraw(key)
    //   (3) the widget has been redrawn       -> unmarkForRedraw(key)

    /**
     * Mark a widget to be redrawn on the next flush.
     *
     * Marking does not redraw anything by itself; call `g_flushWidgets()` for that.
     * Marking the same widget several times before a flush is harmless.
     *
     * @param widgetKey the widget's key
     */
    markForRedraw = (widgetKey: string): void => {
        this.getWidgetsToRedraw().add(widgetKey);
    };

    /**
     * Check whether a widget is waiting to be redrawn. Used by widgets during a
     * flush to decide whether they can skip redrawing.
     *
     * @param widgetKey the widget's key
     * @returns `true` if the widget is marked for redraw
     */
    isMarkedForRedraw = (widgetKey: string): boolean => {
        return this.getWidgetsToRedraw().has(widgetKey);
    };

    /**
     * Remove a widget's redraw mark. Called by the widget itself after it has
     * been redrawn, so that it is skipped on later flushes until marked again.
     *
     * @param widgetKey the widget's key
     */
    unmarkForRedraw = (widgetKey: string): void => {
        this.getWidgetsToRedraw().delete(widgetKey);
    };

    /**
     * Return the live set of widget keys waiting for the next flush.
     *
     * Mutating this set changes pending redraw marks directly; no copy is made.
     *
     * @returns The mutable redraw-key set.
     */
    getWidgetsToRedraw = (): Set<string> => {
        return this._widgetsToRedraw;
    };

    /**
     * Clear all pending widget redraw marks.
     *
     * This only empties the set; it does not redraw widgets or invoke a flush.
     */
    clearRedrawMarks = (): void => {
        this.getWidgetsToRedraw().clear();
    };

    // Shortcuts used by widget views. The helpers own all state.
    addToForceUpdateWidgets = this.markForRedraw;
    removeFromForceUpdateWidgets = this.unmarkForRedraw;
    getForceUpdateWidgets = this.getWidgetsToRedraw;
    getGroupSelection2 = this.getGroupSelection2Widget;
    getSelectedWidgetKeys = () => this.getWidgetEditor().getSelectedWidgetKeys();
    updateSidebar = (flush: boolean) => this.getWidgetsSidebar().updateSidebar(flush);
    getRendererWindowStatus = () => this.getRoot().getWindowState().getState();
    getRendererWindowStatusStr = () => this.getRoot().getWindowState().getStateStr();
    setRendererWindowStatus = (state: rendererWindowState) => this.getRoot().getWindowState().setState(state);
    isEditing = () => this.getRoot().getWindowState().isEditing();
    getChannelsManager = () => this.getRoot().getChannelsManager();
}
