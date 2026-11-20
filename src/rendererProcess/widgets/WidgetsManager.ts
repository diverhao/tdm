import { TextUpdate } from "../widgets/TextUpdate/TextUpdate";
import { Terminal } from "../widgets/Terminal/Terminal";
import { ChannelGraph } from "../widgets/ChannelGraph/ChannelGraph";
import { Calculator } from "../widgets/Calculator/Calculator";
import { Canvas } from "../helperWidgets/Canvas/Canvas";
import { g_flushWidgets } from "../helperWidgets/Root/Root";
import { GroupSelection2 } from "../helperWidgets/GroupSelection/GroupSelection2";
import { MouseSelectionRegion } from "../helperWidgets/MouseSelectionRegion/MouseSelectionRegion";
import { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE, type_dbrData, type_LocalChannel_data } from "../../common/Epics";
import { g_widgets1 } from "../global/GlobalVariables";
import { v4 as uuidv4 } from "uuid";
import { ReadWriteIos } from "../channel/ReadWriteIos";
import { ChannelSeverity, TcaChannel } from "../channel/TcaChannel";
import { Root } from "../helperWidgets/Root/Root";
import { insertToMapAtIndex } from "../../common/GlobalMethods";
import * as GlobalMethods from "../../common/GlobalMethods";
import { Probe } from "../widgets/Probe/Probe";
import { DataViewer } from "../widgets/DataViewer/DataViewer";
import { Talhk } from "../widgets/Talhk/Talhk";
import { XYPlot } from "../widgets/XYPlot/XYPlot";
import { PvTable } from "../widgets/PvTable/PvTable";
import { TextEntry } from "../widgets/TextEntry/TextEntry";
import { ScaledSlider } from "../widgets/ScaledSlider/ScaledSlider";
import { Spinner } from "../widgets/Spinner/Spinner";
import { ThumbWheel } from "../widgets/ThumbWheel/ThumbWheel";
import { ChoiceButton } from "../widgets/ChoiceButton/ChoiceButton";
import { CheckBox } from "../widgets/CheckBox/CheckBox";
import { SlideButton } from "../widgets/SlideButton/SlideButton";
import { BooleanButton } from "../widgets/BooleanButton/BooleanButton";
import { RadioButton } from "../widgets/RadioButton/RadioButton";
import { ComboBox } from "../widgets/ComboBox/ComboBox";
import { BinaryImage } from "../widgets/BinaryImage/BinaryImage";
import { Image } from "../widgets/Image/Image";
import { Repeater } from "../widgets/Repeater/Repeater";
import { Polyline } from "../widgets/Polyline/Polyline";
import { Arc } from "../widgets/Arc/Arc";
import { Rectangle } from "../widgets/Rectangle/Rectangle";
import { Media } from "../widgets/Media/Media";
import { Symbol } from "../widgets/Symbol/Symbol";
import { TextSymbol } from "../widgets/TextSymbol/TextSymbol";
import { LED } from "../widgets/LED/LED";
import { LEDMultiState } from "../widgets/LEDMultiState/LEDMultiState";
import { ByteMonitor } from "../widgets/ByteMonitor/ByteMonitor";
import { BaseWidget } from "../widgets/BaseWidget/BaseWidget";
import { ProfilesViewer } from "../widgets/ProfilesViewer/ProfilesViewer";
import { LogViewer } from "../widgets/LogViewer/LogViewer";
import { TdlViewer } from "../widgets/TdlViewer/TdlViewer";
import { TextEditor } from "../widgets/TextEditor/TextEditor";
import { CaSnooper } from "../widgets/CaSnooper/CaSnooper";
import { Casw } from "../widgets/Casw/Casw";
import { FileConverter } from "../widgets/FileConverter/FileConverter";
import { Meter } from "../widgets/Meter/Meter";
import { Tank } from "../widgets/Tank/Tank";
import { Thermometer } from "../widgets/Thermometer/Thermometer";
import { Label } from "../widgets/Label/Label";
import { EmbeddedDisplay } from "../widgets/EmbeddedDisplay/EmbeddedDisplay";
import { Group } from "../widgets/Group/Group";
import { PvMonitor } from "../widgets/PvMonitor/PvMonitor";
import { FileBrowser } from "../widgets/FileBrowser/FileBrowser";
import { ActionButton } from "../widgets/ActionButton/ActionButton";
import path, { dirname } from "path";
import { Log } from "../../common/Log";
import { SidebarWidgetsList } from "../helperWidgets/SidebarComponents/SidebarWidgetsList";
import { SeqGraph } from "../widgets/SeqGraph/SeqGraph";
import { type_tdl } from "../../common/GlobalVariables";
import { Table } from "../widgets/Table/Table";
import { ErrorBox } from "../widgets/ErrorBox/ErrorBox";
import { EpicsDate } from "../../common/EpicsTime";
import { defaultCanvasTdl, type_base_widget_tdl, type_widget_tdl, type_widget_type_name, widgetMinHeight, widgetMinWidth } from "../../common/types/type_widget_tdl";
import { type_widgetTypeName } from "../global/Widgets";
import { type_widget, WidgetCreator } from "./WidgetCreator";
import { WidgetEditor } from "./WidgetEditor";
import { ChannelsManager } from "../channel/ChannelsManager";


/**
 * Own the widget registry and pending redraw marks for one display window.
 *
 * Canvas, GroupSelection2, and the optional mouse selection region have dedicated
 * slots. Base widgets are looked up in the base-widget map and, when requested,
 * in GroupSelection2. Creation and removal are delegated to {@link WidgetCreator};
 * selection and editing operations are handled by {@link WidgetEditor}.
 */
export class WidgetsManager {

    private readonly _root: Root;
    private readonly _widgetCreator: WidgetCreator;
    private readonly _widgetEditor: WidgetEditor;

    // structural widgets: bottom up Canvas, GroupSelection2, and MouseSelectionRegion
    // the base widgets are between Canvas and GroupSelection2
    private _canvasWidget: Canvas = new Canvas(Canvas.generateDefaultTdl());
    private _mouseSelectionRegionWidget: MouseSelectionRegion | undefined = undefined;
    private _groupSelection2Widget: GroupSelection2 = new GroupSelection2(GroupSelection2.generateDefaultTdl());

    // regular visible widgets, they are derived widgets from BaseWidget
    private _baseWidgets: Map<string, BaseWidget> = new Map();

    // keys of the widgets waiting to be redrawn on the next flush; see "redraw marks" below
    private _widgetsToRedraw: Set<string> = new Set();

    /**
     * Create a widget manager with default structural widgets and empty registries.
     *
     * Creates the associated widget factory and editor. The mouse selection region
     * remains absent until a selection drag creates it.
     *
     * @param root Display root used to access window state and channel management.
     */
    constructor(root: Root) {
        this._root = root;
        this._widgetCreator = new WidgetCreator(this);
        this._widgetEditor = new WidgetEditor(this);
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

    // --------------------- widget creation and removal --------------------

    /**
     * Generate default widget TDL with the requested position and size where supported.
     *
     * @see WidgetCreator.createWidgetDefaultTdl
     */
    createWidgetDefaultTdl = (widgetTypeName: type_widget_type_name, x: number, y: number, width: number, height: number): type_widget_tdl => {
        return this.getWidgetCreator().createWidgetDefaultTdl(widgetTypeName, x, y, width, height);
    };

    /**
     * Build and register a widget, then flush if requested.
     *
     * @see WidgetCreator.createWidget
     */
    createWidget = (widgetTdl: type_widget_tdl, flush: boolean): type_widget => {
        return this.getWidgetCreator().createWidget(widgetTdl, flush);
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
    getWidget = (widgetKey: string, includeSelectedWidgets: boolean): type_widget | undefined => {
        if (widgetKey === this.getCanvasWidget().getWidgetKey()) {
            return this.getCanvasWidget();
        }
        if (widgetKey === this.getGroupSelection2Widget().getWidgetKey()) {
            return this.getGroupSelection2Widget();
        }
        if (widgetKey === this.getMouseSelectionRegionWidget()?.getWidgetKey()) {
            return this.getMouseSelectionRegionWidget();
        }
        if (this.getBaseWidgets().has(widgetKey)) {
            return this.getBaseWidgets().get(widgetKey);
        }
        if (includeSelectedWidgets) {
            return this.getGroupSelection2Widget().getWidget(widgetKey);
        }
        return undefined;
    };

    /**
     * Get the base widgets that are not currently selected, keyed by widget key.
     *
     * Selected base widgets are held by GroupSelection2 instead, so they are
     * not in this map. Use {@link getWidget} with `includeSelectedWidgets` to
     * find a widget either way.
     *
     * This is the live map, not a copy: changing it changes the manager's state.
     *
     * @returns The mutable map of unselected base widgets, keyed by widget key.
     */
    getBaseWidgets = (): Map<string, BaseWidget> => {
        return this._baseWidgets;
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
        this._widgetsToRedraw.add(widgetKey);
    };

    /**
     * Check whether a widget is waiting to be redrawn. Used by widgets during a
     * flush to decide whether they can skip redrawing.
     *
     * @param widgetKey the widget's key
     * @returns `true` if the widget is marked for redraw
     */
    isMarkedForRedraw = (widgetKey: string): boolean => {
        return this._widgetsToRedraw.has(widgetKey);
    };

    /**
     * Remove a widget's redraw mark. Called by the widget itself after it has
     * been redrawn, so that it is skipped on later flushes until marked again.
     *
     * @param widgetKey the widget's key
     */
    unmarkForRedraw = (widgetKey: string): void => {
        this._widgetsToRedraw.delete(widgetKey);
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
        this._widgetsToRedraw.clear();
    };
}
