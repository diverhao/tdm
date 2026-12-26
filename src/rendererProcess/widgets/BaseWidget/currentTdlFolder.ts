import { getParentFolder } from "../../../common/filePath";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";
import type { EmbeddedDisplay } from "../EmbeddedDisplay/EmbeddedDisplay";

/**
 * The folder for the relative file names of a widget: the folder of the TDL file that the widget comes from.
 * For a widget in an EmbeddedDisplay this is not the file of the window.
 */
export const getCurrentTdlFolder = (widget: BaseWidget): string => {
    const parentKey = widget.getEmbeddedDisplayWidgetKey();
    if (parentKey !== "") {
        const parent = g_widgets1.getWidget(parentKey) as EmbeddedDisplay | undefined;
        const parentTdlFileName = parent?.getFullTdlFileName();
        if (parentTdlFileName) {
            return getParentFolder(parentTdlFileName);
        }
    }
    return g_widgets1.getRoot().getDisplayWindowClient().getTdlFolder();
};
