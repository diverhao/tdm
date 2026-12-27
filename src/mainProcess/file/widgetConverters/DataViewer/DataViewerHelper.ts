import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { Log } from "../../../../common/Log";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import * as GlobalMethods from "../../../../common/GlobalMethods";
import path from "path";
import { FileReader } from "../../../file/FileReader";
import { defaultDataViewerTdl, defaultDataViewerTicksInfo, defaultDataViewerYAxis, type_DataViewer_tdl, type_DataViewer_yAxis } from "../../../../common/types/type_widget_tdl";

export class DataViewerHelper extends BaseWidgetHelper {

    static generateDefaultTdl = (): type_DataViewer_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultDataViewerTdl.type);
        return structuredClone({
            ...defaultDataViewerTdl,
            widgetKey: widgetKey,
        });
    };

    /**
     * Convert a StripTool color, "65535 32768 0" for red, green and blue, to "rgba(255, 127.5, 0, 100)"
     */
    private static convertStpColor = (value: string): string | undefined => {
        const rgb = value.trim().split(/\s+/).map((text) => parseInt(text) / 65535 * 255);
        if (rgb.length !== 3 || rgb.some(isNaN)) {
            return undefined;
        }
        return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 100)`;
    };

    static convertStpToTdl = (edl: Record<string, string>, type: "Data Viewer"): type_DataViewer_tdl => {
        Log.debug("\n------------", `Parsing ${type}`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget

        const propertyNames: string[] = [
            "StripConfig",                   // 1.2, ignore
            "Strip.Time.Timespan",           // 3600, ignore
            "Strip.Time.NumSamples",         // 7200,                      -> yAxes[ii]["bufferSize"]
            "Strip.Time.SampleInterval",     // 2.000000, ignore
            "Strip.Time.RefreshInterval",    // 2.000000                   -> text["updatePeriod"]
            "Strip.Color.Background",        // 65535     65535     65535  -> style["backgroundColor"]
            "Strip.Color.Foreground",        // 0         0         0      -> style["color"]
            "Strip.Color.Grid",              // 48891     48891     48891  -> ignore
            "Strip.Color.Color1",            // 0         0         65535  -> color for first curve
            "Strip.Color.Color2",            // 0         0         65535  -> ignore
            "Strip.Color.Color3",            // 0         0         65535  -> ignore
            "Strip.Color.Color4",            // 0         0         65535  -> ignore
            "Strip.Color.Color5",            // 0         0         65535  -> ignore
            "Strip.Color.Color6",            // 0         0         65535  -> ignore
            "Strip.Color.Color7",            // 0         0         65535  -> ignore
            "Strip.Color.Color8",            // 0         0         65535  -> ignore
            "Strip.Color.Color9",            // 0         0         65535  -> ignore
            "Strip.Color.Color10",            // 0         0         65535  -> ignore
            "Strip.Option.GridXon",          // 2                          -> ignore
            "Strip.Option.GridYon",          // 2                          -> ignore
            "Strip.Option.AxisYcolorStat",   // 1                          -> ignore
            "Strip.Option.GraphLineWidth",   // 2                          -> yAxes[ii]["lineWidth"]
            // 0 -- 9
            "Strip.Curve.0.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.0.Units",           // g/s                        -> ignore
            "Strip.Curve.0.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.0.Precision",       // 2                          -> ignore
            "Strip.Curve.0.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.0.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.0.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.0.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.1.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.1.Units",           // g/s                        -> ignore
            "Strip.Curve.1.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.1.Precision",       // 2                          -> ignore
            "Strip.Curve.1.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.1.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.1.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.1.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.2.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.2.Units",           // g/s                        -> ignore
            "Strip.Curve.2.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.2.Precision",       // 2                          -> ignore
            "Strip.Curve.2.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.2.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.2.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.2.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.3.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.3.Units",           // g/s                        -> ignore
            "Strip.Curve.3.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.3.Precision",       // 2                          -> ignore
            "Strip.Curve.3.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.3.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.3.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.3.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.4.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.4.Units",           // g/s                        -> ignore
            "Strip.Curve.4.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.4.Precision",       // 2                          -> ignore
            "Strip.Curve.4.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.4.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.4.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.4.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.5.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.5.Units",           // g/s                        -> ignore
            "Strip.Curve.5.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.5.Precision",       // 2                          -> ignore
            "Strip.Curve.5.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.5.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.5.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.5.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.6.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.6.Units",           // g/s                        -> ignore
            "Strip.Curve.6.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.6.Precision",       // 2                          -> ignore
            "Strip.Curve.6.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.6.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.6.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.6.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.7.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.7.Units",           // g/s                        -> ignore
            "Strip.Curve.7.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.7.Precision",       // 2                          -> ignore
            "Strip.Curve.7.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.7.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.7.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.7.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.8.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.8.Units",           // g/s                        -> ignore
            "Strip.Curve.8.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.8.Precision",       // 2                          -> ignore
            "Strip.Curve.8.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.8.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.8.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.8.PlotStatus",      // 1                          -> yAxis[ii]["show"]

            "Strip.Curve.9.Name",            // CHL_2KCB:FT41170:Flw       -> channelNames[ii]
            "Strip.Curve.9.Units",           // g/s                        -> ignore
            "Strip.Curve.9.Comment",         // 2KCB Disch Flow            -> ignore
            "Strip.Curve.9.Precision",       // 2                          -> ignore
            "Strip.Curve.9.Min",             //  0.00                      -> yAxis[ii]["valMin"]
            "Strip.Curve.9.Max",             //  200.00                    -> yAxis[ii]["valMax"]
            "Strip.Curve.9.Scale",           // 0                          -> yAxis[ii]["displayScale"]
            "Strip.Curve.9.PlotStatus",      // 1                          -> yAxis[ii]["show"]

        ];

        let bufferSize = 5000;
        let lineWidth = 2;
        tdl.text.singleWidget = true;

        for (const propertyName of propertyNames) {
            const propertyValue = edl[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in stp file");
                continue;
            } else {
                if (propertyName === "Strip.Time.NumSamples") {
                    if (!isNaN(parseInt(propertyValue))) {
                        bufferSize = parseInt(propertyValue);
                    }
                } else if (propertyName === "Strip.Time.RefreshInterval") {
                    const seconds = parseFloat(propertyValue);
                    if (seconds > 0) {
                        tdl["text"]["updatePeriod"] = seconds;
                    }
                } else if (propertyName === "Strip.Color.Background") {
                    tdl["style"]["backgroundColor"] = this.convertStpColor(propertyValue) ?? tdl["style"]["backgroundColor"];
                } else if (propertyName === "Strip.Color.Foreground") {
                    tdl["style"]["color"] = this.convertStpColor(propertyValue) ?? tdl["style"]["color"];
                } else if (propertyName === "Strip.Option.GraphLineWidth") {
                    if (!isNaN(parseInt(propertyValue))) {
                        lineWidth = parseInt(propertyValue);
                    }
                } else if (propertyName.match(/^Strip.Curve\.\d\.[a-zA-Z0-9]+$/) !== null) {
                    const propertyNameReduced = propertyName.replace("Strip.Curve.", "");
                    const propertyNameReducedArray = propertyNameReduced.trim().split(".");
                    if (propertyNameReducedArray.length === 2) {
                        const index = parseInt(propertyNameReducedArray[0]);
                        const name = propertyNameReducedArray[1];
                        if (!isNaN(index)) {
                            if (tdl["yAxes"][index] === undefined) {
                                tdl["yAxes"][index] = structuredClone(defaultDataViewerYAxis);
                            }
                            if (tdl["channelNames"][index] === undefined) {
                                tdl["channelNames"][index] = "";
                            }
                            // properties in Strip.Curve.ii
                            if (name === "Name") {
                                tdl["channelNames"][index] = propertyValue.trim();
                            } else if (name === "Min") {
                                const value = parseFloat(propertyValue);
                                if (!isNaN(value)) {
                                    tdl["yAxes"][index]["valMin"] = value;
                                }
                            } else if (name === "Max") {
                                const value = parseFloat(propertyValue);
                                if (!isNaN(value)) {
                                    tdl["yAxes"][index]["valMax"] = value;
                                }
                            } else if (name === "Scale") {
                                const value = parseFloat(propertyValue);
                                if (!isNaN(value)) {
                                    tdl["yAxes"][index]["displayScale"] = value === 0 ? "Linear" : "Log10";
                                }
                            } else if (name === "PlotStatus") {
                                const value = parseFloat(propertyValue);
                                if (!isNaN(value)) {
                                    tdl["yAxes"][index]["show"] = value === 1 ? true : false;
                                }
                            }
                        }
                    }
                }
            }
        }

        // find the color for each curve
        for (const [index, yAxis] of tdl["yAxes"].entries()) {
            const propertyValue = edl[`Strip.Color.Color${index + 1}`];
            // the file does not need to have all curves and colors
            if (yAxis !== undefined && propertyValue !== undefined) {
                yAxis["lineColor"] = this.convertStpColor(propertyValue) ?? yAxis["lineColor"];
            }
        }

        for (let ii = 0; ii < tdl["yAxes"].length; ii++) {
            if (tdl["yAxes"][ii] === undefined) {
                tdl["yAxes"][ii] = structuredClone(defaultDataViewerYAxis);
            }
            if (tdl["channelNames"][ii] === undefined) {
                tdl["channelNames"][ii] = "";
            }
            const yAxis = tdl["yAxes"][ii];
            // the label of a trace is the name of its PV
            yAxis["label"] = tdl["channelNames"][ii];
            yAxis["lineWidth"] = lineWidth;
            yAxis["bufferSize"] = bufferSize;
        }

        return tdl;
    };


    static convertBobToTdl = async (bobWidgetJson: Record<string, any>, type: "stripchart" | "databrowser", fullTdlFileName: string, openFileNames: string[]): Promise<type_DataViewer_tdl> => {
        Log.debug("\n------------", `Parsing "${type}"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "type", // not in tdm
            "name", // not in tdm
            "class", // not in tdm
            "x",
            "y",
            "width",
            "height",
            "actions", // not in tdm
            "rules",
            "scripts", // not in tdm
            "visible", // not in tdm
            "tooltip", // not in tdm
            "foreground_color",
            "background_color",
            "show_grid", // not in tdm
            "title",
            "title_font", // not in tdm
            "label_font", // not in tdm
            "scale_font",
            "show_toolbar", // not in tdm
            "show_legend", // not in tdm
            "start", // not in tdm
            "end", // not in tdm
            "y_axes",
            // title
            // autoscale
            // logscale
            // minimum
            // maximum
            // grid
            // visible
            // color
            "traces",
            // name
            // y_pv
            // y_axis
            // trace_type
            // color
            // width
            // point_type
            // point_size
            // visible
            "configure", // not in tdm
            "open_full", // not in tdm
            "refresh_plot", // not in tdm

            // below are in databrowser
            "file",
            "show_toolbar", // not in tdm
            "selection_value_pv", // not in tdm
        ];

        tdl["style"]["width"] = 400;
        tdl["style"]["height"] = 300;
        tdl["style"]["borderWidth"] = 0;
        tdl["text"]["title"] = "";

        let bobYAxes: any[] = [];
        // an axis that was never edited is not in the file
        const defaultBobYAxis = { title: "Y", valMin: 0, valMax: 100, displayScale: "Linear" };
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));

        for (const propertyName of propertyNames) {
            const propertyValue = bobWidgetJson[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in bob file");
                continue;
            } else {
                if (propertyName === "x") {
                    tdl["style"]["left"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "y") {
                    tdl["style"]["top"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "width") {
                    tdl["style"]["width"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["width"]);
                } else if (propertyName === "height") {
                    tdl["style"]["height"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["height"]);
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "background_color") {
                    tdl["style"]["backgroundColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "title") {
                    tdl["text"]["title"] = BobPropertyConverter.convertBobString(propertyValue);
                } else if (propertyName === "scale_font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "traces") {
                    tdl["yAxes"] = BobPropertyConverter.convertBobStripchartTraces(propertyValue);
                } else if (propertyName === "y_axes") {
                    bobYAxes = BobPropertyConverter.convertBobStripchartYAxes(propertyValue);
                } else if (propertyName === "file") {
                    // read the file for DataBrowser
                    const fileName = BobPropertyConverter.convertBobNameToRead(propertyValue);
                    const currentFolder = path.dirname(fullTdlFileName);
                    const childTdlData = await FileReader.readTdlFile(fileName, undefined, currentFolder, false, openFileNames);
                    const dataViewerWidgetTdl = Object.values(childTdlData?.["tdl"] ?? {})
                        .find((widgetTdl) => widgetTdl["type"] === "DataViewer") as type_DataViewer_tdl | undefined;
                    if (dataViewerWidgetTdl !== undefined) {
                        // the widget has only a place and a size of its own
                        const { left, top, width, height, borderWidth } = tdl["style"];
                        tdl["style"] = { ...dataViewerWidgetTdl["style"], left, top, width, height, borderWidth, boxSizing: "content-box" };
                        tdl["yAxes"] = dataViewerWidgetTdl["yAxes"];
                        tdl["channelNames"] = dataViewerWidgetTdl["channelNames"];
                        tdl["text"]["title"] = dataViewerWidgetTdl["text"]["title"];
                        tdl["text"]["updatePeriod"] = dataViewerWidgetTdl["text"]["updatePeriod"];
                    }
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        if (type === "stripchart") {
            for (const yAxis of tdl["yAxes"]) {
                tdl["channelNames"].push(convertBobPvName((yAxis as any)["channelName"]));
                delete (yAxis as any)["channelName"];

                const bobYAxisIndex = (yAxis as any)["axis"];
                const bobYAxis = bobYAxes[bobYAxisIndex] ?? defaultBobYAxis;
                // next to a trace without a name Phoebus shows only the title of its axis
                yAxis["label"] = yAxis["label"] || bobYAxis["title"];
                yAxis["valMin"] = bobYAxis["valMin"];
                yAxis["valMax"] = bobYAxis["valMax"];
                yAxis["displayScale"] = bobYAxis["displayScale"];
                delete (yAxis as any)["axis"];
            }
        } else if (type === "databrowser") {
            tdl.text.singleWidget = false;
        }

        return tdl;
    };


    /**
     * Convert the contents inside <databrowser> ... </databrowser> of a .plt file to a DataViewer widget
     */
    static convertBobToTdl_databrowser = (bobWidgetJson: Record<string, any>): type_DataViewer_tdl => {
        Log.debug("\n------------", `Parsing "databrowser"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "title",
            "show_toolbar", // not in tdm
            "update_period",
            "scroll_step", // not in tdm
            "scroll", // not in tdm
            "start", // not in tdm
            "end", // not in tdm
            "archive_rescale", // not in tdm
            "foreground",
            "background",
            "title_font", // not in tdm
            "label_font", // not in tdm
            "scale_font",
            "legend_font", // not in tdm
            "axes",
            "annotations",  // not in tdm
            "pvlist",
        ];

        tdl["text"]["title"] = "";

        let bobAxes: ReturnType<typeof BobPropertyConverter.convertBobDataBrowserAxes> = [];
        let bobPvs: ReturnType<typeof BobPropertyConverter.convertBobDataBrowserPvlist> = [];
        // Phoebus adds the axes that a PV uses but that are not in the file
        const defaultBobAxis = { valMin: 0, valMax: 10, displayScale: "Linear" as const };
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));

        for (const propertyName of propertyNames) {
            const propertyValue = bobWidgetJson[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in bob file");
                continue;
            } else {
                if (propertyName === "title") {
                    tdl["text"]["title"] = BobPropertyConverter.convertBobString(propertyValue);
                } else if (propertyName === "update_period") {
                    tdl["text"]["updatePeriod"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["updatePeriod"]);
                } else if (propertyName === "foreground") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobDataBrowserColor(propertyValue);
                } else if (propertyName === "background") {
                    tdl["style"]["backgroundColor"] = BobPropertyConverter.convertBobDataBrowserColor(propertyValue);
                } else if (propertyName === "scale_font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobDataBrowserFont(propertyValue));
                } else if (propertyName === "axes") {
                    bobAxes = BobPropertyConverter.convertBobDataBrowserAxes(propertyValue);
                } else if (propertyName === "pvlist") {
                    bobPvs = BobPropertyConverter.convertBobDataBrowserPvlist(propertyValue);
                    // the traces of a DataViewer cannot be calculated
                    for (const { display_name, name } of propertyValue[0]?.["formula"] ?? []) {
                        BobPropertyConverter.reportMissing(`trace "${BobPropertyConverter.convertBobString(display_name ?? name)}" with a formula in a data browser`);
                    }
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        for (const bobPv of bobPvs) {
            const bobAxis = bobAxes[bobPv["axisIndex"]] ?? defaultBobAxis;
            const yAxis: type_DataViewer_yAxis = {
                label: bobPv["label"],
                valMin: bobAxis["valMin"],
                valMax: bobAxis["valMax"],
                lineWidth: bobPv["lineWidth"],
                lineColor: bobPv["lineColor"],
                show: bobPv["show"], // a hidden axis does not hide its traces
                bufferSize: bobPv["bufferSize"],
                displayScale: bobAxis["displayScale"],
                xData: [],
                yData: [],
                ticksInfo: structuredClone(defaultDataViewerTicksInfo),
            };
            tdl["yAxes"].push(yAxis);
            tdl["channelNames"].push(convertBobPvName(bobPv["channelName"]));
        }

        return tdl;
    };
}
