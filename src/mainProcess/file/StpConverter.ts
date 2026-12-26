import { defaultCanvasTdl } from "../../common/types/type_widget_tdl";
import { DataViewerHelper } from "./widgetConverters/DataViewer/DataViewerHelper";

/**
 * Converts the plot configuration files of StripTool (.stp).
 */
export class StpConverter {
    static parseStp = (
        stpJSON: Record<string, any>,
        tdl: Record<string, any>,
    ) => {
        // add Canvas
        let canvas = structuredClone(defaultCanvasTdl);
        canvas.windowName = "TDM Data Viewer";
        canvas.isUtilityWindow = true;
        canvas.style.position = "absolute";
        tdl["Canvas"] = canvas;

        // add "Data Viewer" widget
        const widgetTdl = DataViewerHelper.convertStpToTdl(stpJSON, "Data Viewer");
        const widgetKey = widgetTdl["widgetKey"];
        tdl[widgetKey] = widgetTdl;
    };

    static convertStpToJSON = (fileLines: string[]) => {
        const result: Record<string, string> = {};
        for (const line of fileLines) {
            const [key, ...values] = line.trim().split(/\s+/);
            if (values.length > 0) {
                result[key] = values.join(" ");
            }
        }
        return result;
    }
}
