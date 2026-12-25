import { TextUpdate } from "../widgets/TextUpdate/TextUpdate";
import { Terminal } from "../widgets/Terminal/Terminal";
import { ChannelGraph } from "../widgets/ChannelGraph/ChannelGraph";
import { Calculator } from "../widgets/Calculator/Calculator";
import { Canvas } from "../helperWidgets/Canvas/Canvas";
import { g_flushWidgets } from "../helperWidgets/Root/Root";
import { GroupSelection2 } from "../helperWidgets/GroupSelection/GroupSelection2";
import { MouseSelectionRegion } from "../helperWidgets/MouseSelectionRegion/MouseSelectionRegion";
import { v4 as uuidv4 } from "uuid";
import * as GlobalMethods from "../../common/GlobalMethods";
import type { type_tdl } from "../../common/types/type_widget_tdl";
import { WidgetMouseCreator } from "./WidgetMouseCreator";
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
import { Log } from "../../common/Log";
import { SeqGraph } from "../widgets/SeqGraph/SeqGraph";
import { Table } from "../widgets/Table/Table";
import { ErrorBox } from "../widgets/ErrorBox/ErrorBox";
import { defaultCanvasTdl, type_base_widget_tdl, type_base_widget_type_name, type_Canvas_tdl, type_GroupSelection2_tdl, type_MouseSelectionRegion_tdl } from "../../common/types/type_widget_tdl";
import type { WidgetsManager } from "./WidgetsManager";
import { normalizeWidgetTdl } from "./WidgetTdl";



/**
 * Widget object types union: 3 special types + BaseWidget.
 * All other widgets extend BaseWidget.
 */
export type type_widget = Canvas | MouseSelectionRegion | GroupSelection2 | BaseWidget;
export type DiscreteStateWidget = LED | LEDMultiState | Symbol | TextSymbol | BooleanButton | SlideButton
    | CheckBox | ChoiceButton | ComboBox | RadioButton;

/**
 * Create widget definitions and manage widget construction and removal.
 *
 * Uses the associated {@link WidgetsManager} for storage and redraw marks.
 * Construction clones the input TDL and substitutes fallback widgets for supported
 * failure cases. Removal releases selection membership and channel references.
 */
export class WidgetCreator {
    private readonly _widgetsManager: WidgetsManager;
    private readonly _mouseCreator = new WidgetMouseCreator(this);

    getMouseCreator = () => this._mouseCreator;
    private getRoot = () => this.getWidgetsManager().getRoot();

    // The manager has already constructed the Canvas (including its macros)
    // and the selection container. Only base widgets come from the remaining entries.
    loadWidgets = (tdl: type_tdl) => {
        for (const widget of Object.values(tdl)) {
            if (widget.type !== "Canvas") {
                this.createBaseWidget(widget, false);
            }
        }
    };

    /**
     * Create a widget factory backed by the supplied display registry.
     *
     * @param widgetsManager Manager used for widget storage, selection, and redraws.
     */
    constructor(widgetsManager: WidgetsManager) {
        this._widgetsManager = widgetsManager;
    }

    /**
     * Return the manager used for widget storage and lifecycle operations.
     *
     * @returns The manager supplied to the constructor.
     */
    getWidgetsManager = (): WidgetsManager => {
        return this._widgetsManager;
    };

    // --------------------- create/remove/get widget(s) --------------------

    /**
     * Create the default TDL (the widget's JSON description) for a new base widget,
     * placed at the given position and size.
     *
     * The TDL comes from the widget class's `generateDefaultTdl()`, which returns
     * a fresh copy each time, so the result can be changed freely. Position and size
     * are written to `style.left`, `style.top`, `style.width` and `style.height`
     * (see {@link placeTdl}).
     *
     * @param widgetTypeName base widget type name, e.g. `"TextUpdate"`
     * @param x left position, in pixels
     * @param y top position, in pixels
     * @param width width, in pixels
     * @param height height, in pixels
     * @returns the widget's TDL
     * @throws {Error} when `widgetTypeName` has no case here. This includes 9 names
     * that are in {@link type_base_widget_type_name}: `Talhk`, `ProfilesViewer`,
     * `LogViewer`, `TdlViewer`, `TextEditor`, `CaSnooper`, `Casw`, `FileConverter`,
     * `ErrorBox`.
     */
    createBaseWidgetDefaultTdl = (widgetTypeName: type_base_widget_type_name, x: number, y: number, width: number, height: number): type_base_widget_tdl => {
        switch (widgetTypeName) {
            case "TextUpdate":
                return this.placeTdl(TextUpdate.generateDefaultTdl(), x, y, width, height);
            case "Terminal":
                return this.placeTdl(Terminal.generateDefaultTdl(), x, y, width, height);
            case "Calculator":
                return this.placeTdl(Calculator.generateDefaultTdl(), x, y, width, height);
            case "TextEntry":
                return this.placeTdl(TextEntry.generateDefaultTdl(), x, y, width, height);
            case "ScaledSlider":
                return this.placeTdl(ScaledSlider.generateDefaultTdl(), x, y, width, height);
            case "Spinner":
                return this.placeTdl(Spinner.generateDefaultTdl(), x, y, width, height);
            case "ThumbWheel":
                return this.placeTdl(ThumbWheel.generateDefaultTdl(), x, y, width, height);
            case "ChoiceButton":
                return this.placeTdl(ChoiceButton.generateDefaultTdl(), x, y, width, height);
            case "CheckBox":
                return this.placeTdl(CheckBox.generateDefaultTdl(), x, y, width, height);
            case "SlideButton":
                return this.placeTdl(SlideButton.generateDefaultTdl(), x, y, width, height);
            case "BooleanButton":
                return this.placeTdl(BooleanButton.generateDefaultTdl(), x, y, width, height);
            case "RadioButton":
                return this.placeTdl(RadioButton.generateDefaultTdl(), x, y, width, height);
            case "ComboBox":
                return this.placeTdl(ComboBox.generateDefaultTdl(), x, y, width, height);
            case "BinaryImage":
                return this.placeTdl(BinaryImage.generateDefaultTdl(), x, y, width, height);
            case "Image":
                return this.placeTdl(Image.generateDefaultTdl(), x, y, width, height);
            case "Repeater":
                return this.placeTdl(Repeater.generateDefaultTdl(), x, y, width, height);
            case "Table":
                return this.placeTdl(Table.generateDefaultTdl(), x, y, width, height);
            case "Polyline":
                return this.placeTdl(Polyline.generateDefaultTdl(), x, y, width, height);
            case "Arc":
                return this.placeTdl(Arc.generateDefaultTdl(), x, y, width, height);
            case "Rectangle":
                return this.placeTdl(Rectangle.generateDefaultTdl(), x, y, width, height);
            case "Media":
                return this.placeTdl(Media.generateDefaultTdl(), x, y, width, height);
            case "Symbol":
                return this.placeTdl(Symbol.generateDefaultTdl(), x, y, width, height);
            case "TextSymbol":
                return this.placeTdl(TextSymbol.generateDefaultTdl(), x, y, width, height);
            case "LED":
                return this.placeTdl(LED.generateDefaultTdl(), x, y, width, height);
            case "LEDMultiState":
                return this.placeTdl(LEDMultiState.generateDefaultTdl(), x, y, width, height);
            case "ByteMonitor":
                return this.placeTdl(ByteMonitor.generateDefaultTdl(), x, y, width, height);
            case "Meter":
                return this.placeTdl(Meter.generateDefaultTdl(), x, y, width, height);
            case "Tank":
                return this.placeTdl(Tank.generateDefaultTdl(), x, y, width, height);
            case "PvMonitor":
                return this.placeTdl(PvMonitor.generateDefaultTdl(), x, y, width, height);
            case "FileBrowser":
                return this.placeTdl(FileBrowser.generateDefaultTdl(), x, y, width, height);
            case "Thermometer":
                return this.placeTdl(Thermometer.generateDefaultTdl(), x, y, width, height);
            case "Label":
                return this.placeTdl(Label.generateDefaultTdl(), x, y, width, height);
            case "EmbeddedDisplay":
                return this.placeTdl(EmbeddedDisplay.generateDefaultTdl(), x, y, width, height);
            case "Group":
                return this.placeTdl(Group.generateDefaultTdl(), x, y, width, height);
            case "ActionButton":
                return this.placeTdl(ActionButton.generateDefaultTdl(), x, y, width, height);
            case "Probe":
                return this.placeTdl(Probe.generateDefaultTdl(), x, y, width, height);
            case "DataViewer":
                return this.placeTdl(DataViewer.generateDefaultTdl(), x, y, width, height);
            case "XYPlot":
                return this.placeTdl(XYPlot.generateDefaultTdl(), x, y, width, height);
            case "ChannelGraph":
                return this.placeTdl(ChannelGraph.generateDefaultTdl(), x, y, width, height);
            case "SeqGraph":
                return this.placeTdl(SeqGraph.generateDefaultTdl(), x, y, width, height);
            case "PvTable":
                return this.placeTdl(PvTable.generateDefaultTdl(), x, y, width, height);
            default:
                throw new Error(`Wrong widget type: ${widgetTypeName} in WidgetCreator.createBaseWidgetDefaultTdl()`);
        }
    };

    /**
     * Create the default TDL for the Canvas.
     *
     * No position or size is applied; the Canvas defaults are kept.
     *
     * @returns a fresh Canvas TDL
     */
    createCanvasWidgetDefaultTdl = (): type_Canvas_tdl => {
        return Canvas.generateDefaultTdl();
    };

    /**
     * Create the default TDL for the drag-selection region, placed at the given point.
     *
     * Only `style.left` and `style.top` are set; the region starts with its default
     * size and grows as the mouse moves.
     *
     * @param x left position, in pixels
     * @param y top position, in pixels
     * @returns a fresh MouseSelectionRegion TDL
     */
    createMouseSelectionRegionWidgetDefaultTdl = (x: number, y: number): type_MouseSelectionRegion_tdl => {
        const tdl = MouseSelectionRegion.generateDefaultTdl();
        tdl.style.left = x;
        tdl.style.top = y;
        return tdl;
    };

    /**
     * Create the default TDL for the group selection box.
     *
     * No position or size is applied; the box sizes itself around the selected widgets.
     *
     * @returns a fresh GroupSelection2 TDL
     */
    createGroupSelection2WidgetDefaultTdl = (): type_GroupSelection2_tdl => {
        return GroupSelection2.generateDefaultTdl();
    };

    /**
     * Set a base widget TDL's position and size in place.
     *
     * Writes the supplied coordinates and dimensions directly to the style object
     * without cloning, validation, or minimum-size enforcement.
     *
     * @param tdl Mutable base-widget definition to position.
     * @param x Left position in pixels.
     * @param y Top position in pixels.
     * @param width Width in pixels.
     * @param height Height in pixels.
     * @returns The same TDL object with its style updated.
     */
    private placeTdl = (tdl: type_base_widget_tdl, x: number, y: number, width: number, height: number): type_base_widget_tdl => {
        tdl.style.left = x;
        tdl.style.top = y;
        tdl.style.width = width;
        tdl.style.height = height;
        return tdl;
    };

    /**
     * Construct a base widget from a cloned TDL without registering or redrawing it.
     *
     * The input is cloned before construction so widget constructors do not mutate
     * the caller's definition. Constructor failures and unsupported widget types
     * are logged and produce an ErrorBox retaining the cloned definition in
     * `originalTdl`.
     *
     * @param widgetTdl Widget definition to clone and instantiate.
     * @returns The constructed base widget, or a fallback ErrorBox.
     * @throws If cloning or construction of the fallback widget fails.
     */
    private _createBaseWidgetObj = (widgetTdl: type_base_widget_tdl): BaseWidget => {
        try {
            widgetTdl = normalizeWidgetTdl(widgetTdl);
            // switch on widgetTdl.type itself so that
            // TypeScript narrows widgetTdl to the matching TDL type in each case
            switch (widgetTdl.type) {
                case "TextUpdate": {
                    return new TextUpdate(widgetTdl);
                }
                case "Terminal": {
                    return new Terminal(widgetTdl);
                }
                case "Calculator": {
                    return new Calculator(widgetTdl);
                }
                case "TextEntry": {
                    return new TextEntry(widgetTdl);
                }
                case "ScaledSlider": {
                    return new ScaledSlider(widgetTdl);
                }
                case "Spinner": {
                    return new Spinner(widgetTdl);
                }
                case "ThumbWheel": {
                    return new ThumbWheel(widgetTdl);
                }
                case "ChoiceButton": {
                    return new ChoiceButton(widgetTdl);
                }
                case "CheckBox": {
                    return new CheckBox(widgetTdl);
                }
                case "SlideButton": {
                    return new SlideButton(widgetTdl);
                }
                case "BooleanButton": {
                    return new BooleanButton(widgetTdl);
                }
                case "RadioButton": {
                    return new RadioButton(widgetTdl);
                }
                case "ComboBox": {
                    return new ComboBox(widgetTdl);
                }
                case "BinaryImage": {
                    return new BinaryImage(widgetTdl);
                }
                case "Image": {
                    return new Image(widgetTdl);
                }
                case "Table": {
                    return new Table(widgetTdl);
                }
                case "Repeater": {
                    return new Repeater(widgetTdl);
                }
                case "Polyline": {
                    return new Polyline(widgetTdl);
                }
                case "Arc": {
                    return new Arc(widgetTdl);
                }
                case "Rectangle": {
                    return new Rectangle(widgetTdl);
                }
                case "Media": {
                    return new Media(widgetTdl);
                }
                case "LED": {
                    return new LED(widgetTdl);
                }
                case "LEDMultiState": {
                    return new LEDMultiState(widgetTdl);
                }
                case "ByteMonitor": {
                    return new ByteMonitor(widgetTdl);
                }
                case "Meter": {
                    return new Meter(widgetTdl);
                }
                case "Tank": {
                    return new Tank(widgetTdl);
                }
                case "PvMonitor": {
                    return new PvMonitor(widgetTdl);
                }
                case "FileBrowser": {
                    return new FileBrowser(widgetTdl);
                }
                case "Thermometer": {
                    return new Thermometer(widgetTdl);
                }
                case "Label": {
                    return new Label(widgetTdl);
                }
                case "EmbeddedDisplay": {
                    return new EmbeddedDisplay(widgetTdl);
                }
                case "Group": {
                    return new Group(widgetTdl);
                }
                case "ActionButton": {
                    return new ActionButton(widgetTdl);
                }
                case "Symbol": {
                    return new Symbol(widgetTdl);
                }
                case "TextSymbol": {
                    return new TextSymbol(widgetTdl);
                }
                case "Probe": {
                    return new Probe(widgetTdl);
                }
                case "DataViewer": {
                    return new DataViewer(widgetTdl);
                }
                case "Talhk": {
                    return new Talhk(widgetTdl);
                }
                case "XYPlot": {
                    return new XYPlot(widgetTdl);
                }
                case "ChannelGraph": {
                    return new ChannelGraph(widgetTdl);
                }
                case "SeqGraph": {
                    return new SeqGraph(widgetTdl);
                }
                case "PvTable": {
                    return new PvTable(widgetTdl);
                }
                case "ProfilesViewer": {
                    return new ProfilesViewer(widgetTdl);
                }
                case "LogViewer": {
                    return new LogViewer(widgetTdl);
                }
                case "TdlViewer": {
                    return new TdlViewer(widgetTdl);
                }
                case "TextEditor": {
                    return new TextEditor(widgetTdl);
                }
                case "CaSnooper": {
                    return new CaSnooper(widgetTdl);
                }
                case "Casw": {
                    return new Casw(widgetTdl);
                }
                case "FileConverter": {
                    return new FileConverter(widgetTdl);
                }
                case "ErrorBox": {
                    return new ErrorBox(widgetTdl);
                }
                default: {
                    const errorMsg = `Unrecognized widget type in WidgetCreator._createBaseWidgetObj()`;
                    throw new Error(errorMsg);
                }
            }
        } catch (e) {
            Log.error(e);
            const errorBoxTdl = ErrorBox.generateDefaultTdl();
            errorBoxTdl["originalTdl"] = structuredClone(widgetTdl);
            return new ErrorBox(errorBoxTdl);
        }

    };

    /**
     * Construct a Canvas from a cloned TDL without registering or redrawing it.
     *
     * @param widgetTdl Canvas definition to clone and instantiate.
     * @returns The Canvas, or a default Canvas carrying the logged construction error.
     * @throws If cloning or construction of the fallback Canvas fails.
     */
    private _createCanvasWidgetObj = (widgetTdl: type_Canvas_tdl): Canvas => {
        widgetTdl = structuredClone(widgetTdl);
        try {
            return new Canvas(widgetTdl);
        } catch (e) {
            Log.error(e);
            const canvas = new Canvas(structuredClone(defaultCanvasTdl));
            canvas.inputTdlVerifyResult = `${e}`;
            return canvas;
        }
    };

    /**
     * Construct a mouse selection region from a cloned TDL without registering it.
     *
     * @param widgetTdl Selection-region definition to clone and instantiate.
     * @returns The constructed mouse selection region.
     * @throws If cloning or construction fails; constructor errors are logged.
     */
    private _createMouseSelectionRegionWidgetObj = (widgetTdl: type_MouseSelectionRegion_tdl): MouseSelectionRegion => {
        widgetTdl = structuredClone(widgetTdl);
        try {
            return new MouseSelectionRegion(widgetTdl);
        } catch (e) {
            Log.error(e);
            throw e;
        }
    };

    /**
     * Construct a group selection widget from a cloned TDL without registering it.
     *
     * @param widgetTdl Group-selection definition to clone and instantiate.
     * @returns The constructed group selection widget.
     * @throws If cloning or construction fails; constructor errors are logged.
     */
    private _createGroupSelection2WidgetObj = (widgetTdl: type_GroupSelection2_tdl): GroupSelection2 => {
        widgetTdl = structuredClone(widgetTdl);
        try {
            return new GroupSelection2(widgetTdl);
        } catch (e) {
            Log.error(e);
            throw e;
        }
    };

    /**
     * Construct a base widget, store it under its widget key, and mark it for redraw.
     *
     * @param widgetTdl Base-widget definition to clone and instantiate.
     * @param flush Whether to flush pending updates immediately when available.
     * @returns The registered base widget, including any ErrorBox fallback.
     * @throws If cloning or construction of the fallback widget fails.
     */
    createBaseWidget = (widgetTdl: type_base_widget_tdl, flush: boolean): BaseWidget => {
        const widgetsManager = this.getWidgetsManager();
        const widget = this._createBaseWidgetObj(widgetTdl);
        widgetsManager.getBaseWidgets().set(widget.getWidgetKey(), widget);

        widgetsManager.markForRedraw(widget.getWidgetKey());
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }

        return widget;
    };

    /**
     * Construct the Canvas, replace its dedicated slot, and mark it for redraw.
     *
     * @param widgetTdl Canvas definition to clone and instantiate.
     * @param flush Whether to flush pending updates immediately when available.
     * @returns The registered Canvas, including any default Canvas fallback.
     * @throws If cloning or construction of the fallback Canvas fails.
     */
    createCanvasWidget = (widgetTdl: type_Canvas_tdl, flush: boolean): Canvas => {
        const widgetsManager = this.getWidgetsManager();
        const widget = this._createCanvasWidgetObj(widgetTdl);
        widgetsManager.setCanvasWidget(widget);

        widgetsManager.markForRedraw(widget.getWidgetKey());
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }

        return widget;
    };

    /**
     * Construct a mouse selection region, replace its slot, and mark it for redraw.
     *
     * @param widgetTdl Selection-region definition to clone and instantiate.
     * @param flush Whether to flush pending updates immediately when available.
     * @returns The registered mouse selection region.
     * @throws If cloning or construction fails.
     */
    createMouseSelectionRegionWidget = (widgetTdl: type_MouseSelectionRegion_tdl, flush: boolean): MouseSelectionRegion => {
        const widgetsManager = this.getWidgetsManager();
        const widget = this._createMouseSelectionRegionWidgetObj(widgetTdl);
        widgetsManager.setMouseSelectionRegionWidget(widget);

        widgetsManager.markForRedraw(widget.getWidgetKey());
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }

        return widget;
    };

    /**
     * Construct a group selection widget, replace its slot, and mark it for redraw.
     *
     * @param widgetTdl Group-selection definition to clone and instantiate.
     * @param flush Whether to flush pending updates immediately when available.
     * @returns The registered group selection widget.
     * @throws If cloning or construction fails.
     */
    createGroupSelection2Widget = (widgetTdl: type_GroupSelection2_tdl, flush: boolean): GroupSelection2 => {
        const widgetsManager = this.getWidgetsManager();
        const widget = this._createGroupSelection2WidgetObj(widgetTdl);
        widgetsManager.setGroupSelection2Widget(widget);

        widgetsManager.markForRedraw(widget.getWidgetKey());
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }

        return widget;
    };

    /**
     * Remove a base widget and release its selection and channel references.
     *
     * Looks up both selected and unselected widgets. Missing keys and structural
     * widgets are ignored. A Group first runs its own removal cleanup. The widget
     * is then removed from GroupSelection2, its channel references are released,
     * and its base-map entry is deleted. The sidebar is updated before an optional
     * flush; removing a selected widget also marks the selection box for redraw.
     *
     * The caller is responsible for deciding whether removal is allowed in the
     * current display mode; this method does not check editing mode.
     *
     * @param widgetKey Key of the base widget to remove.
     * @param flush Whether to flush immediately when the flush function is available.
     */
    removeBaseWidget = (widgetKey: string, flush: boolean): void => {
        const widgetsManager = this.getWidgetsManager();
        const widget = widgetsManager.getWidget(widgetKey, true);
        if (!(widget instanceof BaseWidget)) {
            return;   // not a base widget: Canvas, GroupSelection2, MouseSelectionRegion, or unknown
        }
        // (1) widget-specific cleanup: a Group releases its child widgets
        if (widget instanceof Group) {
            widget.removeThisWidget();
        }
        // (2) if selected, take it out of the selection; only the selection box changes
        const groupSelection2 = widgetsManager.getGroupSelection2Widget();
        if (groupSelection2.getWidgets().delete(widgetKey)) {
            widgetsManager.markForRedraw(groupSelection2.getWidgetKey());
        }
        // A utility widget can own channels beyond its declared channel names.
        widget.clearSchedule();
        widgetsManager.getRoot().getChannelsManager().destroyWidgetChannels(widgetKey);

        // (4) remove it
        widgetsManager.getBaseWidgets().delete(widgetKey);
        // (5) update the sidebar, then flush if asked
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(false);
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }
    };

    /**
     * Clear the drag-selection region and flush its removal when possible.
     *
     * Does nothing when no region exists. Otherwise, clears the dedicated slot,
     * marks `MouseSelectionRegion` for redraw, and flushes if available. Selected
     * base widgets and their channels are unaffected. The caller is responsible for
     * removing the region's mouse listeners before releasing it.
     */
    removeMouseSelectionRegion = (): void => {
        const widgetsManager = this.getWidgetsManager();
        if (widgetsManager.getMouseSelectionRegionWidget() === undefined) {
            return;
        }
        widgetsManager.setMouseSelectionRegionWidget(undefined);
        widgetsManager.markForRedraw("MouseSelectionRegion");
        if (g_flushWidgets !== undefined) {
            g_flushWidgets();
        }
    };



    // re-load this._tdlFileName for this display window
    // (1) destroy all channels, all its promises are rejected
    //     the listeners are all located in DisplayWindowClient, which is not affect by re-loading tdl file
    //     there is no setInterval()
    // (2) obtain meta data before removing all widgets
    // (3) remove all widgets hard, including Canvas and GroupSelection2, no flush to avoid white flash
    // (4) asks main process to read (not re-read per see) the tdl file, and send it
    //     mode, editable, external macros are all preserved
    reloadTdlFile = () => {
        // (1)
        this.getRoot().getChannelsManager().destroyAllChannels();
        // (2)
        const windowId = this.getRoot().getDisplayWindowClient().getWindowId();
        const tdlFileName = this.getTdlFileName();
        const rendererWindowStatus = this.getRoot().getWindowState().isEditing() ? "editing" : "operating";
        const editable = this.getEditable();
        const externalMacros = structuredClone(this.getRoot().getExternalMacros().getArr());
        const externalReplaceMacros = this.getRoot().getUseExternalMacros();
        // (3)
        // this.removeAllWidgetsHard(false);
        // (4)
        this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("reload-tdl-file", {
            displayWindowId: windowId,
            tdlFileName: tdlFileName,
            mode: rendererWindowStatus,
            editable: editable,
            externalMacros: externalMacros,
            replaceMacros: externalReplaceMacros,
        });
    };

    getTdlFileName = () => {
        return this.getRoot().getDisplayWindowClient().getTdlFileName();
    };

    // editable is stored in Root
    getEditable = () => {
        return this.getRoot().getEditable();
    };

    // external and internal macros are stored in Canvas
    // getExternalMacros = () => {
    // 	const canvas = this.getWidget2("Canvas") as Canvas;
    // 	return canvas.getExternalMacros();
    // };

    // whether to override the internal macros is stored in Canvas
    // getExternalReplaceMacros = () => {
    // 	const canvas = this.getWidget2("Canvas") as Canvas;
    // 	return canvas.getExternalReplaceMacros();
    // };

    duplicateDisplay = () => {
        const ipcManager = this.getRoot().getDisplayWindowClient().getIpcManager();

        ipcManager.sendFromRendererProcess("duplicate-display",
            {
                options:
                {
                    tdl: this.getRoot().getDisplayWindowClient().getDisplayWindowFile().generateTdl() as type_tdl,
                    mode: this.getRoot().getWindowState().isEditing() ? "editing" : "operating",
                    externalMacros: this.getRoot().getExternalMacros().getArr(),
                    windowId: this.getRoot().getDisplayWindowClient().getWindowId(),
                }
            });
        // }
    };

    // ------------- group/copy/paste/cut/duplicate/remove selected widgets -----------

    // todo: under what condition we can group widgets
    groupSelectedWidgets = () => {
        const newGroupName = `group-${uuidv4()}`;
        const groupSelection2 = this.getWidgetsManager().getGroupSelection2Widget();
        if (groupSelection2.getWidgets().size === 0) return;
        for (let widget of [...groupSelection2.getWidgets().values()]) {
            if (widget instanceof BaseWidget) {
                widget.addToGroup(newGroupName);
            }
        }
        this.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    };

    // todo: under what condition we can ungroup widgets
    ungroupSelectedWidgets = () => {
        const groupSelection2 = this.getWidgetsManager().getGroupSelection2Widget();
        let changed = false;
        for (let widget of [...groupSelection2.getWidgets().values()]) {
            if (widget instanceof BaseWidget && widget.isInGroup()) {
                widget.removeFromGroup();
                changed = true;
            }
        }
        if (changed) this.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    };

    copySelectedWidgets = async () => {
        const result: Record<string, any>[] = [];
        for (let widgetKey of this.getWidgetsManager().getWidgetEditor().getSelectedWidgetKeys()) {
            const widget = this.getWidgetsManager().getWidget(widgetKey, true);
            if (widget instanceof BaseWidget) {
                const widgetTdl = widget.getTdlCopy(true);
                result.push(widgetTdl);
            }
        }
        try {
            await navigator.clipboard.writeText(JSON.stringify(result, null, 4));
        } catch (e) {
            Log.error(e);
        }

    };

    // (1) copy selected widgets
    // (2) remove selected widgets and flush with GroupSelection2
    cutSelectedWidgets = async (doFlush: boolean) => {
        // (1)
        await this.copySelectedWidgets();
        // (2)
        this.getWidgetsManager().markForRedraw("GroupSelection2");
        this.removeSelectedWidgets(doFlush);
    };

    removeSelectedWidgets = (doFlush: boolean) => {
        const selectedWidgetKeys = this.getWidgetsManager().getWidgetEditor().getSelectedWidgetKeys();
        if (selectedWidgetKeys.length === 0) return;
        for (let widgetKey of selectedWidgetKeys) {
            this.removeBaseWidget(widgetKey, false);
        }
        this.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(false);

        if (doFlush) {
            g_flushWidgets();
        }
    };

    // copy and paste, paste to (x+10, y+10)
    duplicateSelectedWidgets = async (doFlush: boolean) => {
        await this.copySelectedWidgets();
        await this.pasteSelectedWidgets(false);
    };


    /**
     * paste the clipboard stuff, follwing this order:
     *  - if the clipboard contains widget tdls, then create the widgets
     *  - if the clipboard contains image or pdf data uri, create a Media widget, embed the uri
     *  - otherwise, do nothing
     * 
     */
    // (1) deselect all widgets
    // (2) read from clipboard
    // (3) calculate the selected widget's boundaries, it is an array of widgetTdls
    // (4) change key
    // (5) update each widget's coordinate according to the mouse position
    // (6) strip off the group
    // (7) create the widget without flush
    // (8) select the new widget, simple select
    // (9) calculate sidebar, flush widgets, together with GroupSelection2
    pasteSelectedWidgets = async (byMouse: boolean) => {
        const originalSize = this.getWidgetsManager().getBaseWidgets().size;
        // (1)
        this.getWidgetsManager().deselectAllWidgets(false);

        // (2)
        try {
            const resultRaw = await navigator.clipboard.readText();
            const result = JSON.parse(resultRaw);
            // (3)
            let xmin = 10000;
            let ymin = 10000;
            for (let widgetTdl of result) {
                xmin = Math.min(xmin, widgetTdl.style.left);
                ymin = Math.min(ymin, widgetTdl.style.top);
            }
            for (let widgetTdl of result) {
                // (4)
                const newWidgetKey = GlobalMethods.generateWidgetKey(widgetTdl.type);
                widgetTdl.key = newWidgetKey;
                widgetTdl.widgetKey = newWidgetKey;
                // (5)
                if (byMouse) {
                    widgetTdl.style.left = widgetTdl.style.left - xmin + this.getRoot().getDisplayWindowClient().getContextMenu().getContextMenuCursorPosition()[0];
                    widgetTdl.style.top = widgetTdl.style.top - ymin + this.getRoot().getDisplayWindowClient().getContextMenu().getContextMenuCursorPosition()[1];
                } else {
                    widgetTdl.style.top = widgetTdl.style.top + 10;
                    widgetTdl.style.left = widgetTdl.style.left + 10;
                }
                // (6)
                widgetTdl["groupNames"] = [];
                // (7)
                const widget = this.createBaseWidget(widgetTdl, false);
                // (8)
                if (widget instanceof BaseWidget) {
                    widget.createSidebar();
                    widget.simpleSelect(false);
                }
            }
            // (9)
            this.getWidgetsManager().markForRedraw("GroupSelection2");
            // (10)
            this.getWidgetsManager().getWidgetsSidebar().updateSidebar(false);
            g_flushWidgets();
        } catch (e) {
            Log.error(e);
            try {
                const imageTypes = ["image/png", "image/jpg"];
                const clipboardItems = await navigator.clipboard.read();

                for (const clipboardItem of clipboardItems) {
                    for (const type of clipboardItem.types) {
                        const widgetTdl = this.createBaseWidgetDefaultTdl("Media", 0, 0, 100, 100);

                        const blob = await clipboardItem.getType(type);
                        const dataType = blob.type;
                        if (imageTypes.includes(dataType) && widgetTdl.type === "Media") {
                            const base64Prefix = `data:${dataType};base64,`;
                            widgetTdl["text"]["fileName"] = `${base64Prefix}${GlobalMethods.arrayBufferToBase64(await blob.arrayBuffer())}`;
                            const widget = this.createBaseWidget(widgetTdl, true);
                            if (widget instanceof BaseWidget) {
                                widget.createSidebar();
                            }
                        }
                    }
                }
            } catch (e) {
                Log.error(e);
            }
        } finally {
            if (this.getWidgetsManager().getBaseWidgets().size !== originalSize) {
                this.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
            }
        }
    };

    copyDisplayContents = async () => {
        const result = this.getRoot().getDisplayWindowClient().getDisplayWindowFile().generateTdl();
        try {
            await navigator.clipboard.writeText(JSON.stringify(result, null, 4));
        } catch (e) {
            Log.error(e);
        }

    };


}
