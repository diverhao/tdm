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
            "x_axis",
            "y_axis",
            // The limits of the axes and limits_from_pv are converted together below.
            "data_width", // not in tdm, an NTNDArray knows its size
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
                    tdl["regionsOfInterest"] = BobPropertyConverter.convertBobImageRois(propertyValue);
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

        // Phoebus sets the coordinates of the image edges independently of the array resolution.
        // Its Y minimum is the bottom edge, so 480 to 0 places row zero at the top.
        const x = bobWidgetJson["x_axis"]?.[0];
        const y = bobWidgetJson["y_axis"]?.[0];
        const number = BobPropertyConverter.convertBobNum;
        const hasLimits = x?.minimum || x?.maximum || y?.minimum || y?.maximum;
        tdl.text.axisMode = "pv";
        // Phoebus leaves out a limit with its default, which is 0 or 100 for both axes, whatever the size of the data is.
        // The PVs of the regions have the units of these axes. Without limits and regions the pixels of the image tell more.
        if ((hasLimits || tdl.regionsOfInterest.length > 0) && !BobPropertyConverter.convertBobBoolean(bobWidgetJson["limits_from_pv"], false)) {
            const xMin = number(x?.minimum, 0);
            const xMax = number(x?.maximum, 100);
            const yMin = number(y?.minimum, 0);
            const yMax = number(y?.maximum, 100);
            if (xMin !== xMax && yMin !== yMax && Number.isFinite(xMax - xMin) && Number.isFinite(yMax - yMin)) {
                Object.assign(tdl.text, { axisMode: "fixed", xMin, xMax, yMin, yMax });
            }
        }
        return tdl;
    };
}
