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
import type { WidgetsManager } from "./WidgetsManager";



/**
 * Widget object types union: 3 special types + BaseWidget.
 * All other widgets extend BaseWidget.
 */
export type type_widget = Canvas | MouseSelectionRegion | GroupSelection2 | BaseWidget;

/**
 * Create widget definitions and manage widget construction and removal.
 *
 * Uses the associated {@link WidgetsManager} for storage and redraw marks.
 * Construction clones the input TDL and substitutes fallback widgets for supported
 * failure cases. Removal releases selection membership and channel references.
 */
export class WidgetCreator {
    private readonly _widgetsManager: WidgetsManager;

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
     * Create the default TDL (the widget's JSON description) for a new widget,
     * placed at the given position and size.
     *
     * The TDL comes from the widget class's `generateDefaultTdl()`, which returns
     * a fresh copy each time, so the result can be changed freely.
     *
     * Position and size are written to `style.left`, `style.top`, `style.width`
     * and `style.height` (see {@link placeTdl}), except:
     * - `MouseSelectionRegion`: only `left` and `top`
     * - `Canvas` and `GroupSelection2`: none; their defaults are kept
     *
     * @param widgetTypeName widget type name, e.g. `"TextUpdate"`
     * @param x left position, in pixels
     * @param y top position, in pixels
     * @param width width, in pixels
     * @param height height, in pixels
     * @returns the widget's TDL
     * @throws {Error} when `widgetTypeName` has no case here. This includes 8 names
     * that are in {@link type_widget_type_name}: `Talhk`, `ProfilesViewer`,
     * `LogViewer`, `TdlViewer`, `TextEditor`, `CaSnooper`, `Casw`, `FileConverter`.
     */
    createWidgetDefaultTdl = (widgetTypeName: type_widget_type_name, x: number, y: number, width: number, height: number): type_widget_tdl => {
        switch (widgetTypeName) {
            case "MouseSelectionRegion": {
                const tdl = MouseSelectionRegion.generateDefaultTdl();
                tdl.style.left = x;
                tdl.style.top = y;
                return tdl;
            }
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
            case "Canvas":
                return Canvas.generateDefaultTdl();
            case "GroupSelection2":
                return GroupSelection2.generateDefaultTdl();
            default:
                throw new Error(`Wrong widget type: ${widgetTypeName} in WidgetCreator.createWidgetDefaultTdl()`);
        }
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
     * Construct a widget from a cloned TDL without registering or redrawing it.
     *
     * The input is cloned before construction so widget constructors do not mutate
     * the caller's definition. Constructor failures and unsupported widget types
     * are logged. Selection-widget failures are rethrown; other failures produce a
     * default Canvas when the widget key contains `Canvas`, or an ErrorBox retaining
     * the cloned definition in `originalTdl` otherwise.
     *
     * @param widgetTdl Widget definition to clone and instantiate.
     * @returns The constructed widget, or a fallback Canvas or ErrorBox.
     * @throws If cloning fails, a selection-widget constructor fails, or construction
     * of the fallback widget fails.
     */
    private _createWidgetObj = (widgetTdl: type_widget_tdl): type_widget => {
        // make a copy, do not use original
        widgetTdl = structuredClone(widgetTdl);
        let widgetKey: string = widgetTdl.widgetKey;
        try {
            // switch on widgetTdl.type itself (not the string copy above), so that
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
                case "Canvas": {
                    return new Canvas(widgetTdl);
                }
                case "MouseSelectionRegion": {
                    return new MouseSelectionRegion(widgetTdl);
                }
                case "GroupSelection2": {
                    return new GroupSelection2(widgetTdl);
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
                default: {
                    const errorMsg = `Wrong widget type: ${widgetTdl.type} in WidgetCreator.createWidgetObj()`;
                    throw new Error(errorMsg);
                }
            }
        } catch (e) {
            Log.error(e);
            if (widgetTdl.type === "MouseSelectionRegion" || widgetTdl.type === "GroupSelection2") {
                // built by our own code, not read from a file: a failure here is a bug
                throw e;
            }

            if (widgetKey.includes("Canvas")) {
                const canvas = new Canvas(structuredClone(defaultCanvasTdl));
                canvas.inputTdlVerifyResult = `${e}`;
                return canvas;
            }

            const errorBoxTdl = ErrorBox.generateDefaultTdl();
            errorBoxTdl["originalTdl"] = structuredClone(widgetTdl);
            return new ErrorBox(errorBoxTdl);
        }

    };

    /**
     * Construct a widget from its TDL and register it with the widgets manager.
     *
     * Uses {@link _createWidgetObj} to clone the input and handle construction
     * failures. Canvas and selection widgets replace their dedicated slots; base
     * widgets are stored under their widget key. The registered widget is marked
     * for redraw, then pending updates are flushed if requested and available.
     *
     * @param widgetTdl Definition used to construct the widget.
     * @param flush Whether to flush pending widget updates immediately.
     * @returns The registered widget, including any construction fallback.
     * @throws If construction fails without a fallback or produces an unsupported
     * widget object.
     */
    createWidget = (widgetTdl: type_widget_tdl, flush: boolean): type_widget => {
        const widgetsManager = this.getWidgetsManager();
        const widget = this._createWidgetObj(widgetTdl);

        if (widget instanceof Canvas) {
            widgetsManager.setCanvasWidget(widget);
        } else if (widget instanceof MouseSelectionRegion) {
            widgetsManager.setMouseSelectionRegionWidget(widget);
        } else if (widget instanceof GroupSelection2) {
            widgetsManager.setGroupSelection2Widget(widget);
        } else if (widget instanceof BaseWidget) {
            widgetsManager.getBaseWidgets().set(widget.getWidgetKey(), widget);
        } else {
            // should never be here
            const unexpected: never = widget;
            throw new Error(`Unknown widget object: ${unexpected}`);
        }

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
        // (3) release its channels; skip any channel that is not open
        const channelNames = widget.getChannelNames();
        const channelsManager = widgetsManager.getRoot().getChannelsManager();
        for (const channelName of channelNames) {
            // notify the main process, and remove the widget key from this channel
            channelsManager.getChannelCreator().destroyChannel(channelName, widgetKey);
        }

        // (4) remove it
        widgetsManager.getBaseWidgets().delete(widgetKey);
        // (5) update the sidebar, then flush if asked
        g_widgets1.updateSidebar(false);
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

}
