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


export class WidgetsManager {

    // structural widgets: bottom up Canvas, GroupSelection2, and MouseSelectionRegion
    // the base widgets are between Canvas and GroupSelection2
    private _canvasWidget: Canvas = new Canvas(Canvas.generateDefaultTdl());
    private _mouseSelectionRegionWidget: MouseSelectionRegion | undefined = undefined;
    private _groupSelection2Widget: GroupSelection2 = new GroupSelection2(GroupSelection2.generateDefaultTdl());

    // regular visible widgets, they are derived widgets from BaseWidget
    private _baseWidgets: Map<string, BaseWidget> = new Map();

    // keys of the widgets waiting to be redrawn on the next flush; see "redraw marks" below
    private _widgetsToRedraw: Set<string> = new Set();

    constructor() { }

    createWidget = (widgetTdl: type_widget_tdl, flush: boolean): type_widget => {

        const widget = WidgetCreator.createWidgetObj(widgetTdl);

        if (widget instanceof Canvas) {
            this._canvasWidget = widget;
        } else if (widget instanceof MouseSelectionRegion) {
            this._mouseSelectionRegionWidget = widget;
        } else if (widget instanceof GroupSelection2) {
            this._groupSelection2Widget = widget;
        } else if (widget instanceof BaseWidget) {
            this._baseWidgets.set(widget.getWidgetKey(), widget);
        } else {
            // should never be here
            const unexpected: never = widget;
            throw new Error(`Unknown widget object: ${unexpected}`);
        }

        this.markForRedraw(widget.getWidgetKey());
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }

        return widget;
    }

    /**
     * Remove a widget from this display window via the widget key. If the widget key does not match
     * any widget key in the display window, do nothing <br>
     * (1) deselect all widgets, so that this widget is migrated from GroupSelection2 to g_widgets <br>
     * (2) let this widget to be flushed <br>
     * (3) remove TcaChannels associated with this widget <br>
     * (4) delete the entry in this._widgets <br>
     * (5) delete the entry in GroupSelection2, the widget might in there too <br>
     * (6) update sidebar <br>
     * @param {string} widgetKey The widgetKey that will be removed
     * @param {boolean} deselectAllWidgets If we want to deselect all widgets during this process. Set to false when we remove MouseSelectionRegion
     * @param {boolean} doFlush If we want to flush the widgets
     * @returns {void}
     */
    removeBaseWidget = (widgetKey: string, flush: boolean): void => {
        if (!this.hasWidget(widgetKey)) {
            return;
        }

        // (0) special case: Group widget
        if (widgetKey.includes("Group_")) {
            try {
                const widget = this.getWidget(widgetKey, true);
                if (widget instanceof Group) {
                    widget.removeThisWidget();
                }
            } catch (e) {
                Log.error(e);
            }
        }

        // (0.5) remove all intervals and timeouts

        // (1)
        this.deselectAllWidgets(false);
        // (2)
        this.markForRedraw(widgetKey);
        // (3)
        // disconnect channels
        const widget = this.getWidget(widgetKey, true);
        if (widget instanceof BaseWidget) {
            const tcaChannelNames = widget.getChannelNames();
            for (const tcaChannelName of tcaChannelNames) {
                this.removeTcaChannel(tcaChannelName, widgetKey);
            }
        }
        // (4)
        this._baseWidgets.delete(widgetKey);
        // (5)
        const groupSelection2Widget = this.getGroupSelection2Widget();
        groupSelection2Widget.getWidgets().delete(widgetKey);
        // (6)
        g_widgets1.updateSidebar(flush);
    };

    /**
     * Remove the mouse selection region (the dashed box shown while dragging to
     * select widgets) and flush, so the box disappears from the display.
     *
     * Called by MouseSelectionRegion itself on mouse-up, after it has removed
     * its window listeners.
     *
     * It does not go through {@link removeBaseWidget}: the selection region is
     * not in the base widgets map, has no channels, and removing it must not
     * deselect the widgets that the drag has just selected.
     */
    removeMouseSelectionRegion = () => {
        if (this._mouseSelectionRegionWidget === undefined) {
            return;
        }
        this._mouseSelectionRegionWidget = undefined;
        this.markForRedraw("MouseSelectionRegion");
        if (g_flushWidgets !== undefined) {
            g_flushWidgets();
        }
    };

    /**
     * Deselect every selected widget.
     *
     * Selected base widgets are held by GroupSelection2. Each one loses its
     * selection outline and is moved back to the base widgets. Then the sidebar
     * is updated and GroupSelection2 is marked for redraw, so that the selection
     * box disappears.
     *
     * The change only shows up on the next flush, unless `flush` is `true`.
     *
     * @param flush whether to flush right away
     */
    deselectAllWidgets = (flush: boolean): void => {
        // (1) deselect each selected widget: remove its outline and move it
        //     from GroupSelection2 back to the base widgets
        const group = this.getGroupSelection2Widget();

        for (let widget of group.getWidgets().values()) {
            widget.simpleDeselect(false);
        }
        // (2) update the sidebar, and redraw GroupSelection2 so that the
        //     selection box disappears
        g_widgets1.updateSidebar(false);
        this.markForRedraw("GroupSelection2");
        // (3) flush now if asked
        if (flush) {
            g_flushWidgets();
        }
    };

    /**
     * Remove all widgets, including Canvas, GroupSelection2 and MouseSelectionRegion. Basically empty the Widget._widgets map. Used when we load/reload the tdl file. <br>
     * (1) deselect all widgets, and flush <br>
     * (2) add everyone, including Canvas, GroupSelection2, and others, to forceUpdateWidgets() <br>
     * (3) clear this._widgets <br>
     * (4) flush <br>
     */
    removeAllWidgetsHard = (doFlush: boolean) => {
        // (1)
        this.deselectAllWidgets(true);
        // (2)
        const widgetKeys = this.getWidgets().keys();
        for (let widgetKey of widgetKeys) {
            // do not add
            // this.addToForceUpdateWidgets(widgetKey);
        }
        // (3)
        this.getWidgets().clear();
        // (4)
        if (doFlush) {
            g_flushWidgets();
        }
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
     */
    getBaseWidgets = (): Map<string, BaseWidget> => {
        return this._baseWidgets;
    };

    // ----------------- structural widgets ---------------------

    /**
     * Get the Canvas widget. Every display has exactly one.
     */
    getCanvasWidget = (): Canvas => {
        return this._canvasWidget;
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
     * Get the GroupSelection2 widget, the box around the currently selected
     * widgets. Every display has exactly one.
     */
    getGroupSelection2Widget = (): GroupSelection2 => {
        return this._groupSelection2Widget;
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

}