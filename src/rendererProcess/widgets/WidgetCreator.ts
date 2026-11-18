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



/**
 * Widget object types union: 3 special types + BaseWidget.
 * All other widgets extend BaseWidget.
 */
export type type_widget = Canvas | MouseSelectionRegion | GroupSelection2 | BaseWidget;

export class WidgetCreator {
    private constructor() { }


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
     * @param widgetType widget type name, e.g. `"TextUpdate"`
     * @param x left position, in pixels
     * @param y top position, in pixels
     * @param width width, in pixels
     * @param height height, in pixels
     * @returns the widget's TDL
     * @throws {Error} when `widgetTypeName` has no case here. This includes 8 names
     * that are in {@link type_widget_type_name}: `Talhk`, `ProfilesViewer`,
     * `LogViewer`, `TdlViewer`, `TextEditor`, `CaSnooper`, `Casw`, `FileConverter`.
     */
    static createWidgetDefaultTdl = (widgetTypeName: type_widget_type_name, x: number, y: number, width: number, height: number): type_widget_tdl => {
        switch (widgetTypeName) {
            case "MouseSelectionRegion": {
                const tdl = MouseSelectionRegion.generateDefaultTdl();
                tdl.style.left = x;
                tdl.style.top = y;
                return tdl;
            }
            case "TextUpdate":
                return WidgetCreator.placeTdl(TextUpdate.generateDefaultTdl(), x, y, width, height);
            case "Terminal":
                return WidgetCreator.placeTdl(Terminal.generateDefaultTdl(), x, y, width, height);
            case "Calculator":
                return WidgetCreator.placeTdl(Calculator.generateDefaultTdl(), x, y, width, height);
            case "TextEntry":
                return WidgetCreator.placeTdl(TextEntry.generateDefaultTdl(), x, y, width, height);
            case "ScaledSlider":
                return WidgetCreator.placeTdl(ScaledSlider.generateDefaultTdl(), x, y, width, height);
            case "Spinner":
                return WidgetCreator.placeTdl(Spinner.generateDefaultTdl(), x, y, width, height);
            case "ThumbWheel":
                return WidgetCreator.placeTdl(ThumbWheel.generateDefaultTdl(), x, y, width, height);
            case "ChoiceButton":
                return WidgetCreator.placeTdl(ChoiceButton.generateDefaultTdl(), x, y, width, height);
            case "CheckBox":
                return WidgetCreator.placeTdl(CheckBox.generateDefaultTdl(), x, y, width, height);
            case "SlideButton":
                return WidgetCreator.placeTdl(SlideButton.generateDefaultTdl(), x, y, width, height);
            case "BooleanButton":
                return WidgetCreator.placeTdl(BooleanButton.generateDefaultTdl(), x, y, width, height);
            case "RadioButton":
                return WidgetCreator.placeTdl(RadioButton.generateDefaultTdl(), x, y, width, height);
            case "ComboBox":
                return WidgetCreator.placeTdl(ComboBox.generateDefaultTdl(), x, y, width, height);
            case "BinaryImage":
                return WidgetCreator.placeTdl(BinaryImage.generateDefaultTdl(), x, y, width, height);
            case "Image":
                return WidgetCreator.placeTdl(Image.generateDefaultTdl(), x, y, width, height);
            case "Repeater":
                return WidgetCreator.placeTdl(Repeater.generateDefaultTdl(), x, y, width, height);
            case "Table":
                return WidgetCreator.placeTdl(Table.generateDefaultTdl(), x, y, width, height);
            case "Polyline":
                return WidgetCreator.placeTdl(Polyline.generateDefaultTdl(), x, y, width, height);
            case "Arc":
                return WidgetCreator.placeTdl(Arc.generateDefaultTdl(), x, y, width, height);
            case "Rectangle":
                return WidgetCreator.placeTdl(Rectangle.generateDefaultTdl(), x, y, width, height);
            case "Media":
                return WidgetCreator.placeTdl(Media.generateDefaultTdl(), x, y, width, height);
            case "Symbol":
                return WidgetCreator.placeTdl(Symbol.generateDefaultTdl(), x, y, width, height);
            case "TextSymbol":
                return WidgetCreator.placeTdl(TextSymbol.generateDefaultTdl(), x, y, width, height);
            case "LED":
                return WidgetCreator.placeTdl(LED.generateDefaultTdl(), x, y, width, height);
            case "LEDMultiState":
                return WidgetCreator.placeTdl(LEDMultiState.generateDefaultTdl(), x, y, width, height);
            case "ByteMonitor":
                return WidgetCreator.placeTdl(ByteMonitor.generateDefaultTdl(), x, y, width, height);
            case "Meter":
                return WidgetCreator.placeTdl(Meter.generateDefaultTdl(), x, y, width, height);
            case "Tank":
                return WidgetCreator.placeTdl(Tank.generateDefaultTdl(), x, y, width, height);
            case "PvMonitor":
                return WidgetCreator.placeTdl(PvMonitor.generateDefaultTdl(), x, y, width, height);
            case "FileBrowser":
                return WidgetCreator.placeTdl(FileBrowser.generateDefaultTdl(), x, y, width, height);
            case "Thermometer":
                return WidgetCreator.placeTdl(Thermometer.generateDefaultTdl(), x, y, width, height);
            case "Label":
                return WidgetCreator.placeTdl(Label.generateDefaultTdl(), x, y, width, height);
            case "EmbeddedDisplay":
                return WidgetCreator.placeTdl(EmbeddedDisplay.generateDefaultTdl(), x, y, width, height);
            case "Group":
                return WidgetCreator.placeTdl(Group.generateDefaultTdl(), x, y, width, height);
            case "ActionButton":
                return WidgetCreator.placeTdl(ActionButton.generateDefaultTdl(), x, y, width, height);
            case "Probe":
                return WidgetCreator.placeTdl(Probe.generateDefaultTdl(), x, y, width, height);
            case "DataViewer":
                return WidgetCreator.placeTdl(DataViewer.generateDefaultTdl(), x, y, width, height);
            case "XYPlot":
                return WidgetCreator.placeTdl(XYPlot.generateDefaultTdl(), x, y, width, height);
            case "ChannelGraph":
                return WidgetCreator.placeTdl(ChannelGraph.generateDefaultTdl(), x, y, width, height);
            case "SeqGraph":
                return WidgetCreator.placeTdl(SeqGraph.generateDefaultTdl(), x, y, width, height);
            case "PvTable":
                return WidgetCreator.placeTdl(PvTable.generateDefaultTdl(), x, y, width, height);
            case "Canvas":
                return Canvas.generateDefaultTdl();
            case "GroupSelection2":
                return GroupSelection2.generateDefaultTdl();
            default:
                throw new Error(`Wrong widget type: ${widgetTypeName} in WidgetsManager.createWidgetDefaultTdl()`);
        }
    };

    /**
     * Write position and size into a base widget's TDL.
     *
     * @returns the same TDL object, changed in place
     */
    private static placeTdl = (tdl: type_base_widget_tdl, x: number, y: number, width: number, height: number): type_base_widget_tdl => {
        tdl.style.left = x;
        tdl.style.top = y;
        tdl.style.width = width;
        tdl.style.height = height;
        return tdl;
    };

    /**
     * Create a widget object from its TDL.
     *
     * This only builds the object. It does not add the widget to the widgets
     * list or redraw anything; the caller does that.
     *
     * The TDL is copied first, so the caller's object is never changed.
     *
     * If building fails (unknown widget type, or the widget's constructor
     * throws), the error is logged and a stand-in is returned, so that one
     * broken widget does not stop the whole display from loading:
     * - Canvas: a default Canvas, with the error in `inputTdlVerifyResult`
     * - any other widget: an ErrorBox that keeps the original TDL in `originalTdl`
     *
     * @param widgetTdl the widget's TDL
     * @returns the widget object, or a stand-in as described above
     * @throws when a selection widget (`MouseSelectionRegion` or `GroupSelection2`)
     * fails. These are built by our own code, not read from a file, so a failure
     * is a bug and is not hidden behind a stand-in.
     */
    static createWidgetObj = (widgetTdl: type_widget_tdl): type_widget => {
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
                    const errorMsg = `Wrong widget type: ${widgetTdl.type} in Widgets.createWidget()`;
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

}