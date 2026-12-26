import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import * as GlobalMethods from "../../../../common/GlobalMethods";
import { type_Image_tdl, defaultImageTdl } from "../../../../common/types/type_widget_tdl";

export class ImageHelper extends BaseWidgetHelper {


    static generateDefaultTdl = (): type_Image_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultImageTdl["type"]);
        return structuredClone({
            ...defaultImageTdl,
            widgetKey: widgetKey,
        });
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_Image_tdl => {
        Log.debug("\n------------", `Parsing "image"`, "------------------\n");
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
            "visible",
            "tooltip", // not in tdm
            "pv_name",
            "border_alarm_sensitive",
            "background_color",
            "foreground_color",
            "show_toolbar", // not in tdm
            "color_map",
            "color_bar", // not in tdm
            "x_axis", // only the title, the limits come from the size of the image
            "y_axis", // only the title
            "limits_from_pv", // not in tdm
            "data_width", // not in tdm
            "data_height", // not in tdm
            "interpolation", // not in tdm
            "color_mode", // not in tdm
            "unsigned", // not in tdm
            "autoscale",
            "logscale", // not in tdm
            "minimum",
            "maximum",
            "cursor_info_pv", // not in tdm
            "x_pv", // not in tdm
            "y_pv", // not in tdm
            "cursor_info", // not in tdm
            "cursor_crosshair", // not in tdm
            "crosshair_location", // not in tdm
            "rois",
            "configure", // not in tdm

            // Color Bar Properties (within color_bar):
            // visible
            // bar_size
            // scale_font

            // X/Y Axis Properties (within x_axis and y_axis):
            // visible
            // title
            // minimum
            // maximum
            // title_font
            // scale_font

            // ROI Properties (within rois array):
            // name
            // color
            // visible
            // interactive
            // x_pv
            // y_pv
            // width_pv
            // height_pv
            // file
            // x_value
            // y_value
            // width_value
            // height_value

        ];

        tdl["style"]["left"] = 0;
        tdl["style"]["top"] = 0;
        tdl["style"]["width"] = 400;
        tdl["style"]["height"] = 300;
        tdl["style"]["backgroundColor"] = "rgba(255, 255, 255, 1)";
        tdl["text"]["colorMap"] = "viridis";
        tdl["text"]["zMin"] = 0;
        tdl["text"]["zMax"] = 255;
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
                } else if (propertyName === "visible") {
                    tdl["text"]["invisibleInOperation"] = !BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "pv_name") {
                    tdl["channelNames"].push(convertBobPvName(BobPropertyConverter.convertBobString(propertyValue)));
                } else if (propertyName === "border_alarm_sensitive") {
                    tdl["text"]["alarmBorder"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "background_color") {
                    tdl["style"]["backgroundColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "color_map") {
                    tdl["text"]["colorMap"] = BobPropertyConverter.convertBobColorMap(propertyValue);
                } else if (propertyName === "x_axis") {
                    tdl["text"]["xLabel"] = BobPropertyConverter.convertBobImageAxisTitle(propertyValue, "X");
                } else if (propertyName === "y_axis") {
                    tdl["text"]["yLabel"] = BobPropertyConverter.convertBobImageAxisTitle(propertyValue, "Y");
                } else if (propertyName === "rois") {
                    const regionsOfInterest = BobPropertyConverter.convertBobImageRois(propertyValue);
                    if (this.hasPixelAxes(bobWidgetJson)) {
                        tdl["regionsOfInterest"] = regionsOfInterest;
                    } else if (regionsOfInterest.length > 0) {
                        Log.warn("Skip the regions of Phoebus image", tdl["channelNames"], "because they do not count pixels from the top left corner");
                    }
                } else if (propertyName === "autoscale") {
                    tdl["text"]["autoZ"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "minimum") {
                    tdl["text"]["zMin"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "maximum") {
                    tdl["text"]["zMax"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["zMax"]);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        return tdl;
    };

    /**
     * The regions of Phoebus have the units of the axes. In TDM they count the pixels from the top left corner, so the
     * axes must do the same.
     */
    private static hasPixelAxes = (bobWidgetJson: Record<string, any>): boolean => {
        const number = (propertyValue: string[] | undefined, defaultValue: number) => BobPropertyConverter.convertBobNum(propertyValue, defaultValue);
        const xAxis = bobWidgetJson["x_axis"]?.[0];
        const yAxis = bobWidgetJson["y_axis"]?.[0];
        return BobPropertyConverter.convertBobBoolean(bobWidgetJson["limits_from_pv"], false)
            || (number(xAxis?.["minimum"], 0) === 0 && number(xAxis?.["maximum"], 100) === number(bobWidgetJson["data_width"], 100)
                && number(yAxis?.["maximum"], 100) === 0 && number(yAxis?.["minimum"], 0) === number(bobWidgetJson["data_height"], 100));
    };
}
