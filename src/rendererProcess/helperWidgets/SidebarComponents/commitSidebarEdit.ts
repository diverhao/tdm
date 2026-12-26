import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../Root/Root";

/**
 * Finish an edit made in the sidebar: store one undo step and draw the widget and the selection again. <br>
 *
 * Colour edits pass false for recordHistory. The colour picker calls back on every mouse move and stores
 * one undo step itself when the colour is chosen. <br>
 *
 * The settings page of a running plot uses some of the sidebar components, too. That is not an edit of the display,
 * except for the Data Viewer, which can be set up only while it runs.
 */
export function commitSidebarEdit(widgetKey: string, recordHistory: boolean = true) {
    const isEdit = g_widgets1.isEditing() || g_widgets1.getBaseWidget(widgetKey)?.getType() === "DataViewer";
    if (recordHistory && isEdit) {
        g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    }
    g_widgets1.addToForceUpdateWidgets(widgetKey);
    g_widgets1.addToForceUpdateWidgets("GroupSelection2");
    g_flushWidgets();
}
