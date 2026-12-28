import { TextUpdate } from "../widgets/TextUpdate/TextUpdate";
import { Terminal } from "../widgets/Terminal/Terminal";
import { ChannelGraph } from "../widgets/ChannelGraph/ChannelGraph";
import { Calculator } from "../widgets/Calculator/Calculator";
import { Canvas } from "../helperWidgets/Canvas/Canvas";
import { getScrollLeft, getScrollTop, g_widgets1 } from "../global/GlobalVariables";
import { g_flushWidgets } from "../helperWidgets/Root/Root";
import { GroupSelection2 } from "../helperWidgets/GroupSelection/GroupSelection2";
import { MouseSelectionRegion } from "../helperWidgets/MouseSelectionRegion/MouseSelectionRegion";
import { v4 as uuidv4 } from "uuid";
import * as GlobalMethods from "../../common/GlobalMethods";
import type { type_tdl } from "../../common/types/type_widget_tdl";
import { WidgetMouseCreator } from "./WidgetMouseCreator";
import { Probe } from "../widgets/Probe/Probe";
import { DataViewer } from "../widgets/DataViewer/DataViewer";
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
import { renameNumberedWidgets, renewGroupNames, renewWidgetKeys } from "./renewWidgetKeys";
import { isSameWidget } from "../history/ActionHistory";

/**
 * Widget object types union: 3 special types + BaseWidget.
 * All other widgets extend BaseWidget.
 */
export type type_widget = Canvas | MouseSelectionRegion | GroupSelection2 | BaseWidget;
export type DiscreteStateWidget = LED | LEDMultiState | Symbol | TextSymbol | BooleanButton | SlideButton
    | CheckBox | ChoiceButton | ComboBox | RadioButton;

/** The keys of the widgets that are not in the map of the base widgets. */
const structuralKeys = new Set(["Canvas", "GroupSelection2", "MouseSelectionRegion"]);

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

    /**
     * Create a widget factory backed by the supplied display registry.
     *
     * @param widgetsManager Manager used for widget storage, selection, and redraws.
     */
    constructor(widgetsManager: WidgetsManager) {
        this._widgetsManager = widgetsManager;
    }

    // ---------------------- default definitions ----------------------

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
     * @throws {Error} when `widgetTypeName` has no case here. This includes 8 names
     * that are in {@link type_base_widget_type_name}: `ProfilesViewer`,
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

    // ------------------- create and remove widgets -------------------

    // The manager has already constructed the Canvas (including its macros)
    // and the selection container. Only base widgets come from the remaining entries.
    loadWidgets = (tdl: type_tdl) => {
        // the Canvas of a hand-written file can lack its type, and a null entry becomes an ErrorBox
        const entries = renameNumberedWidgets(Object.entries(tdl).filter(([key, widget]) => key !== "Canvas" && widget?.type !== "Canvas"));
        // Two widgets with the same key would replace each other. One keeps the key, because Groups and Repeaters may
        // know it by this key. The others are named like their entry in the file.
        const owners = new Map<unknown, unknown>();
        for (const [key, widget] of entries) {
            if (!owners.has(widget?.widgetKey) || widget?.widgetKey === key) owners.set(widget?.widgetKey, widget);
        }
        const isUsable = (key: unknown) => typeof key === "string" && key !== "" && !structuralKeys.has(key);
        for (const [key, widget] of entries) {
            if (isUsable(widget?.widgetKey) && owners.get(widget?.widgetKey) === widget) {
                this.createBaseWidget(widget as type_base_widget_tdl, false);
                continue;
            }
            const newKey = isUsable(key) && !owners.has(key) ? key : GlobalMethods.generateWidgetKey(`${widget?.type ?? "Widget"}`);
            Log.error(`Widget ${key} has no key of its own (${widget?.widgetKey}), it becomes ${newKey}`);
            const fields = typeof widget === "object" ? widget : undefined;
            this.createBaseWidget({ ...fields, widgetKey: newKey, key: newKey } as type_base_widget_tdl, false);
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
            const originalTdl: Record<string, any> = typeof widgetTdl === "object" && widgetTdl !== null ? structuredClone(widgetTdl) : {};
            errorBoxTdl["originalTdl"] = originalTdl;
            // Group, EmbeddedDisplay and Repeater know their widgets by the original key
            if (typeof originalTdl["widgetKey"] === "string" && originalTdl["widgetKey"] !== "") {
                errorBoxTdl["widgetKey"] = originalTdl["widgetKey"];
                errorBoxTdl["key"] = originalTdl["widgetKey"];
            }
            return new ErrorBox(errorBoxTdl);
        }
    };

    /**
     * Construct a Canvas from a cloned TDL without registering or redrawing it.
     *
     * @param widgetTdl Canvas definition to clone and instantiate.
     * @returns The Canvas, or a default Canvas with its macros and the logged construction error.
     * @throws If cloning or construction of the fallback Canvas fails.
     */
    private _createCanvasWidgetObj = (widgetTdl: type_Canvas_tdl): Canvas => {
        widgetTdl = structuredClone(widgetTdl);
        try {
            return new Canvas(widgetTdl);
        } catch (e) {
            Log.error(e);
            const canvas = this._createDefaultCanvas(widgetTdl);
            canvas.inputTdlVerifyResult = `${e}`;
            return canvas;
        }
    };

    /**
     * The default Canvas with the macros of an invalid one. The names of the PVs depend on them, a widget must not write
     * to another PV because the grid or a color in the file is wrong.
     */
    private _createDefaultCanvas = (invalidTdl: Partial<type_Canvas_tdl> | null): Canvas => {
        try {
            return new Canvas({ ...structuredClone(defaultCanvasTdl), macros: invalidTdl?.macros, phoebus: invalidTdl?.phoebus });
        } catch {
            // the macros are the invalid part
            return new Canvas(structuredClone(defaultCanvasTdl));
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
     * Remove a base widget and release its selection and channel references.
     *
     * Looks up both selected and unselected widgets. Missing keys and structural
     * widgets are ignored. A Group, a Repeater and an EmbeddedDisplay first run their
     * own removal cleanup. The widget is then removed from GroupSelection2, its channel references are released,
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
        const widget = this.getWidgetsManager().getWidget(widgetKey, true);
        if (!(widget instanceof BaseWidget)) {
            return;   // not a base widget: Canvas, GroupSelection2, MouseSelectionRegion, or unknown
        }
        this.discardBaseWidget(widget);
        this.getWidgetsManager().getWidgetsSidebar().updateSidebar(false);
        if (flush && g_flushWidgets !== undefined) {
            g_flushWidgets();
        }
    };

    /** Remove a widget, but leave the sidebar as it is. */
    private discardBaseWidget = (widget: BaseWidget): void => {
        const widgetsManager = this.getWidgetsManager();
        const widgetKey = widget.getWidgetKey();
        // (1) widget-specific cleanup: a Group releases its child widgets, the others remove the widgets they created
        if (widget instanceof Group || widget instanceof Repeater || widget instanceof EmbeddedDisplay) {
            widget.removeThisWidget();
        }
        if (widget instanceof TextEditor && this.canEdit()) {
            // undo brings it back, but not a row of a Repeater or a part of an embedded display that is replaced in operation
            this.getRoot().getDisplayWindowClient().getDisplayWindowFile().keepTextEditor(widget);
        }
        // (2) if selected, take it out of the selection; only the selection box changes
        const groupSelection2 = widgetsManager.getGroupSelection2Widget();
        if (groupSelection2.getWidgets().delete(widgetKey)) {
            widgetsManager.markForRedraw(groupSelection2.getWidgetKey());
        }
        // (3) release its channels, a utility widget can own more than its declared channel names
        widget.dispose();
        widgetsManager.getRoot().getChannelsManager().destroyWidgetChannels(widgetKey);

        // (4) remove it
        widgetsManager.getBaseWidgets().delete(widgetKey);
        widgetsManager.unmarkForRedraw(widgetKey);

        // (5) a changed text has a mark in the title, and the main process would still ask about it
        if (widget instanceof TextEditor && widget.getModified()) {
            widgetsManager.getRoot().getDisplayWindowClient().updateWindowTitle();
        }
    };

    /**
     * Clear the drag-selection region and flush its removal when possible.
     *
     * Does nothing when no region exists. Otherwise, removes its mouse listeners,
     * clears the dedicated slot, marks `MouseSelectionRegion` for redraw, and flushes
     * if available. Selected base widgets and their channels are unaffected.
     */
    removeMouseSelectionRegion = (): void => {
        const widgetsManager = this.getWidgetsManager();
        const region = widgetsManager.getMouseSelectionRegionWidget();
        if (region === undefined) {
            return;
        }
        region.stopListeners();
        widgetsManager.setMouseSelectionRegionWidget(undefined);
        widgetsManager.markForRedraw("MouseSelectionRegion");
        if (g_flushWidgets !== undefined) {
            g_flushWidgets();
        }
    };

    // ----------------------- the whole display -----------------------

    /**
     * Ask the main process to read the TDL file again and to send its contents.
     *
     * The present display keeps running until the new contents arrive: the new Root then
     * disposes this one with its channels. If the file cannot be read, nothing is lost.
     * The mode, the editable state and the external macros are preserved.
     *
     * The user is asked first if there are changes that are not in the file.
     */
    reloadTdlFile = () => {
        if (this.getTdlFileName() === "") {
            Log.info("This display does not come from a file, there is nothing to reload.");
            return;
        }
        this.getRoot().getDisplayWindowClient().getDisplayWindowFile()
            .askBeforeReplacing("Save changes to this display before reloading it?", this.requestReload);
    };

    private requestReload = () => {
        const displayWindowClient = this.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("reload-tdl-file", {
            displayWindowId: displayWindowClient.getWindowId(),
            tdlFileName: this.getTdlFileName(),
            mode: this.getRoot().getWindowState().isEditing() ? "editing" : "operating",
            editable: this.getEditable(),
            externalMacros: this.getRoot().getExternalMacros().getArr(),
        });
    };

    duplicateDisplay = () => {
        const displayWindowClient = this.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("duplicate-display", {
            options: {
                tdl: displayWindowClient.getDisplayWindowFile().generateTdl() as type_tdl,
                mode: this.getRoot().getWindowState().isEditing() ? "editing" : "operating",
                externalMacros: this.getRoot().getExternalMacros().getArr(),
                windowId: displayWindowClient.getWindowId(),
            }
        });
    };

    copyDisplayContents = async () => {
        const result = this.getRoot().getDisplayWindowClient().getDisplayWindowFile().generateTdl();
        try {
            await navigator.clipboard.writeText(JSON.stringify(result, null, 4));
        } catch (e) {
            Log.error(e);
        }
    };

    // ----- group/copy/paste/cut/duplicate/remove selected widgets -----

    // These change the display, so they do nothing while it is running. Each of them
    // registers one action, after everything is in place, and none if nothing changed.

    // todo: under what condition we can group widgets
    groupSelectedWidgets = () => {
        const selectedWidgets = [...this.getWidgetsManager().getGroupSelection2Widget().getWidgets().values()];
        if (!this.canEdit() || selectedWidgets.length === 0) return;
        const newGroupName = `group-${uuidv4()}`;
        for (const widget of selectedWidgets) {
            widget.addToGroup(newGroupName);
        }
        this.registerAction();
    };

    // todo: under what condition we can ungroup widgets
    ungroupSelectedWidgets = () => {
        const groupedWidgets = [...this.getWidgetsManager().getGroupSelection2Widget().getWidgets().values()].filter(widget => widget.isInGroup());
        if (!this.canEdit() || groupedWidgets.length === 0) return;
        for (const widget of groupedWidgets) {
            widget.removeFromGroup();
        }
        this.registerAction();
    };

    /**
     * The definitions of the selected widgets as they are now, from the back to the front. They keep their keys: when
     * they are pasted, the keys tell which widgets belong to a copied Group or Repeater.
     */
    private getSelectedWidgetTdls = (): Record<string, any>[] => {
        const widgets = this.getWidgetsManager().getGroupSelection2Widget().getWidgetsInDisplayOrder();
        return JSON.parse(JSON.stringify(widgets.map(widget => widget.getTdlCopy(false))));
    };

    /**
     * Write the definitions of the selected widgets to the clipboard.
     *
     * @returns Whether the widgets are on the clipboard. It is left alone when nothing is selected.
     */
    copySelectedWidgets = async (widgetTdls: Record<string, any>[] = this.getSelectedWidgetTdls()): Promise<boolean> => {
        if (widgetTdls.length === 0) return false;
        try {
            await navigator.clipboard.writeText(JSON.stringify(widgetTdls, null, 4));
            return true;
        } catch (e) {
            Log.error(e);
            return false;
        }
    };

    /** Remove the selected widgets after they are on the clipboard. If that fails they stay. */
    cutSelectedWidgets = async (doFlush: boolean) => {
        if (!this.canEdit()) return;
        const widgetTdls = this.getSelectedWidgetTdls();
        if (await this.copySelectedWidgets(widgetTdls)) {
            // the selection can change while the clipboard is written, and a widget that was edited is not on the clipboard
            const copiedWidgetTdls = widgetTdls.filter(widgetTdl => {
                const widget = this.getWidgetsManager().getBaseWidget(widgetTdl.widgetKey);
                return widget !== undefined && isSameWidget(widgetTdl, widget.getTdlCopy(false));
            });
            this.removeSelectedWidgets(doFlush, copiedWidgetTdls.map(({ widgetKey }) => widgetKey));
        }
    };

    removeSelectedWidgets = (doFlush: boolean, widgetKeys: string[] = this.getWidgetsManager().getSelectedWidgetKeys()) => {
        const widgetsManager = this.getWidgetsManager();
        const widgets = widgetKeys.flatMap(widgetKey => widgetsManager.getBaseWidget(widgetKey) ?? []);
        if (!this.canEdit() || widgets.length === 0) return;
        widgets.forEach(this.discardBaseWidget);
        this.registerAction();
        widgetsManager.markForRedraw("GroupSelection2");
        widgetsManager.getWidgetsSidebar().updateSidebar(false);
        if (doFlush) {
            g_flushWidgets();
        }
    };

    // copy and paste, paste to (x+10, y+10)
    duplicateSelectedWidgets = async () => {
        const widgetTdls = this.getSelectedWidgetTdls();
        if (this.canEdit() && await this.copySelectedWidgets(widgetTdls) && this.canEdit()) {
            // the clipboard is not read again, another program can have written to it
            this.insertWidgets(widgetTdls as type_base_widget_tdl[], undefined, 10);
        }
    };

    /**
     * Paste the clipboard contents:
     *  - widget definitions become new widgets, which are selected afterwards
     *  - otherwise, each image becomes a Media widget that contains the image
     *  - anything else is ignored
     *
     * @param byMouse Paste at the position of the context menu, otherwise next to the original.
     */
    pasteSelectedWidgets = async (byMouse: boolean) => {
        if (!this.canEdit()) return;
        // another menu can be opened, or the page can be scrolled, while the clipboard is read
        const position = byMouse ? this.getContextMenuPosition() : undefined;
        this.getWidgetsManager().deselectAllWidgets(false);
        let widgetTdls: type_base_widget_tdl[] = [];
        let imageTdls: type_base_widget_tdl[] = [];
        try {
            const text = await navigator.clipboard.readText().catch(e => {
                Log.error(e);
                return "";
            });
            widgetTdls = this.parseWidgetTdls(text);
            if (widgetTdls.length === 0) imageTdls = await this.readClipboardImages();
        } catch (e) {
            Log.error(e);
        }
        if (!this.canEdit()) return;
        if (imageTdls.length > 0) {
            // there is no original beside which it is placed
            this.insertWidgets(imageTdls, position, 0);
        } else {
            this.insertWidgets(widgetTdls, position, 10);
        }
    };

    /** Where on the page the context menu was opened. Its own position is relative to the window. */
    private getContextMenuPosition = (): [number, number] => {
        const [x, y] = this.getRoot().getDisplayWindowClient().getContextMenu().getContextMenuCursorPosition();
        return [x + getScrollLeft(), y + getScrollTop()];
    };

    /**
     * Add copied widgets to the display and select them.
     *
     * @param position Where they are placed on the page.
     * @param distance How far from the place in their definitions they are, if there is no position.
     */
    private insertWidgets = (widgetTdls: type_base_widget_tdl[], position: [number, number] | undefined, distance: number) => {
        const widgetsManager = this.getWidgetsManager();
        const numWidgets = widgetsManager.getBaseWidgets().size;
        try {
            try {
                if (widgetTdls.length > 0) {
                    // other widgets can have been selected while the clipboard was read or written
                    widgetsManager.deselectAllWidgets(false);
                    this.pasteWidgetTdls(widgetTdls, position, distance);
                }
            } finally {
                // also when only some of the widgets could be created
                if (widgetsManager.getBaseWidgets().size !== numWidgets) this.registerAction();
            }
        } catch (e) {
            Log.error(e);
        }
        widgetsManager.markForRedraw("GroupSelection2");
        widgetsManager.getWidgetsSidebar().updateSidebar(false);
        g_flushWidgets();
    };

    /** The widget definitions in a clipboard text, an empty array if it contains something else. */
    private parseWidgetTdls = (text: string): type_base_widget_tdl[] => {
        try {
            const items = JSON.parse(text);
            if (Array.isArray(items)) {
                return items.filter(item => typeof item?.type === "string" && Number.isFinite(item.style?.left) && Number.isFinite(item.style?.top));
            }
        } catch {
            // an ordinary text, for example a channel name
        }
        return [];
    };

    private pasteWidgetTdls = (widgetTdls: type_base_widget_tdl[], position: [number, number] | undefined, distance: number) => {
        renewWidgetKeys(widgetTdls);
        renewGroupNames(widgetTdls);

        let dx = distance;
        let dy = distance;
        if (position !== undefined) {
            dx = position[0] - Math.min(...widgetTdls.map(widgetTdl => widgetTdl.style.left));
            dy = position[1] - Math.min(...widgetTdls.map(widgetTdl => widgetTdl.style.top));
        }

        const widgetKeys: string[] = [];
        for (const widgetTdl of widgetTdls) {
            widgetTdl.style.left += dx;
            widgetTdl.style.top += dy;
            // a widget on a closed tab was copied hidden, the pasted Group decides again what is shown
            if (widgetTdl.style.display === "none") widgetTdl.style.display = "inline-flex";
            const widget = this.createBaseWidget(widgetTdl, false);
            widget.simpleSelect(false);
            widgetKeys.push(widget.getWidgetKey());
        }
        Group.hideUnselectedItems(widgetKeys);
    };

    /** One Media widget definition for each image on the clipboard. */
    private readClipboardImages = async (): Promise<type_base_widget_tdl[]> => {
        const imageTypes = ["image/png", "image/jpeg", "image/jpg"];
        const widgetTdls: type_base_widget_tdl[] = [];
        for (const clipboardItem of await navigator.clipboard.read()) {
            // the other types are the same image in another format
            const type = clipboardItem.types.find(type => imageTypes.includes(type));
            const widgetTdl = this.createBaseWidgetDefaultTdl("Media", 0, 0, 100, 100);
            if (type !== undefined && widgetTdl.type === "Media") {
                const blob = await clipboardItem.getType(type);
                widgetTdl.text.fileName = `data:${type};base64,${GlobalMethods.arrayBufferToBase64(await blob.arrayBuffer())}`;
                widgetTdls.push(widgetTdl);
            }
        }
        return widgetTdls;
    };

    private registerAction = () => {
        this.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    };

    // The display can start to run, or be replaced, while an action waits for the clipboard.
    private canEdit = () => this.getRoot().getWindowState().isEditing() && g_widgets1 === this.getWidgetsManager();

    // ---------------------------- getters ----------------------------

    /**
     * Return the manager used for widget storage and lifecycle operations.
     *
     * @returns The manager supplied to the constructor.
     */
    getWidgetsManager = (): WidgetsManager => {
        return this._widgetsManager;
    };

    getMouseCreator = () => this._mouseCreator;
    private getRoot = () => this.getWidgetsManager().getRoot();

    getTdlFileName = () => {
        return this.getRoot().getDisplayWindowClient().getTdlFileName();
    };

    // editable is stored in Root
    getEditable = () => {
        return this.getRoot().getEditable();
    };
}
