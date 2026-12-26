import { Log } from "../../../common/Log";
import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import type { type_base_widget_type_name } from "../../../common/types/type_widget_tdl";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { DisplayWindowClient } from "./DisplayWindowClient";
import { rendererWindowState } from "./WindowState";

/** The widget that each subcommand of "create-widget" creates */
const createdWidgets = new Map<unknown, type_base_widget_type_name>([
    ["text-update", "TextUpdate"],
    ["binary-image", "BinaryImage"],
    ["table", "Table"],
    ["image", "Image"],
    ["repeater", "Repeater"],
    ["terminal", "Terminal"],
    ["calculator", "Calculator"],
    ["label", "Label"],
    ["meter", "Meter"],
    ["tank", "Tank"],
    ["thermometer", "Thermometer"],
    ["text-entry", "TextEntry"],
    ["scaled-slider", "ScaledSlider"],
    ["spinner", "Spinner"],
    ["thumb-wheel", "ThumbWheel"],
    ["choice-button", "ChoiceButton"],
    ["check-box", "CheckBox"],
    ["slide-button", "SlideButton"],
    ["boolean-button", "BooleanButton"],
    ["radio-button", "RadioButton"],
    ["combo-box", "ComboBox"],
    ["polyline", "Polyline"],
    ["arc", "Arc"],
    ["rectangle", "Rectangle"],
    ["media", "Media"],
    ["symbol", "Symbol"],
    ["text-symbol", "TextSymbol"],
    ["led", "LED"],
    ["led-multi-state", "LEDMultiState"],
    ["byte-monitor", "ByteMonitor"],
    ["probe", "Probe"],
    ["pv-table", "PvTable"],
    ["data-viewer", "DataViewer"],
    ["xy-plot", "XYPlot"],
    ["channel-graph", "ChannelGraph"],
    ["seq-graph", "SeqGraph"],
    ["embedded-display", "EmbeddedDisplay"],
    ["group", "Group"],
    ["action-button", "ActionButton"],
    ["pv-monitor", "PvMonitor"],
    ["file-browser", "FileBrowser"],
]);

/**
 * Do what the user chose in the context menu. In desktop mode the menu belongs to the main process, which sends the
 * command, in web mode it is a part of the page.
 */
export const runContextMenuCommand = (
    displayWindowClient: DisplayWindowClient,
    { command, subcommand }: IpcMainProcToDispWin["context-menu-command"],
) => {
    Log.info("context menu command:", command, "subcommand", subcommand);
    switch (command) {
        // editing mode
        case "create-widget": {
            const widgetType = createdWidgets.get(subcommand);
            if (widgetType !== undefined) {
                g_widgets1.getWidgetCreator().getMouseCreator().createWidgetFromMouse(widgetType);
            }
            break;
        }
        case "select-all-widgets":
            g_widgets1.getWidgetEditor().selectAllWidgets(true);
            break;
        case "execute-display":
            g_widgets1.getRoot().getWindowModeController().setMode(rendererWindowState.operating, true, true).catch(Log.error);
            break;
        case "reload-display":
            g_widgets1.getWidgetCreator().reloadTdlFile();
            break;
        case "save-display":
            displayWindowClient.getDisplayWindowFile().saveTdl(displayWindowClient.getTdlFileName()).catch(Log.error);
            break;
        case "save-display-as":
            displayWindowClient.getDisplayWindowFile().saveTdl("").catch(Log.error);
            break;
        case "download-display":
            displayWindowClient.getDisplayWindowFile().downloadTdl(displayWindowClient.getTdlFileName());
            break;
        case "toggle-title":
            displayWindowClient.toggleWindowTitle();
            break;
        case "copy-widgets":
            g_widgets1.getWidgetCreator().copySelectedWidgets();
            break;
        case "paste-widgets":
            g_widgets1.getWidgetCreator().pasteSelectedWidgets(true);
            break;
        case "cut-widgets":
            g_widgets1.getWidgetCreator().cutSelectedWidgets(true);
            break;
        case "delete-widgets":
            g_widgets1.getWidgetCreator().removeSelectedWidgets(true);
            break;
        case "duplicate-widgets":
            g_widgets1.getWidgetCreator().duplicateSelectedWidgets();
            break;
        case "undo":
            displayWindowClient.getDisplayWindowFile().undo();
            break;
        case "redo":
            displayWindowClient.getDisplayWindowFile().redo();
            break;
        case "group-widgets":
            g_widgets1.getWidgetCreator().groupSelectedWidgets();
            break;
        case "ungroup-widgets":
            g_widgets1.getWidgetCreator().ungroupSelectedWidgets();
            break;
        case "align-widgets":
            g_widgets1.getWidgetEditor().alignSelectedWidgets(subcommand as "left" | "center" | "right" | "top" | "middle" | "bottom", true);
            break;
        case "bring-widgets-to":
            g_widgets1.getWidgetEditor().moveSelectedWidgetsInZ(subcommand as "front" | "forward" | "back" | "backward", true);
            break;
        case "distribute-widgets":
            g_widgets1.getWidgetEditor().distributeSelectedWidgets(subcommand as "left" | "center" | "right" | "top" | "middle" | "bottom", true);
            break;
        case "match-widgets-size":
            g_widgets1.getWidgetEditor().matchWidgetsSize(subcommand as "width" | "height", true);
            break;
        case "show-tdl-file-contents":
            displayWindowClient.getDisplayWindowFile().showTdlFileContents();
            break;

        // operating mode
        case "edit-display":
            g_widgets1.getRoot().getWindowModeController().setMode(rendererWindowState.editing, true, true).catch(Log.error);
            break;
        case "copy-display-contents":
            g_widgets1.getWidgetCreator().copyDisplayContents();
            break;
        case "copy-widget-pv-names":
            g_widgets1.getChannelsManager().copyWidgetChannelNames((subcommand as string[])[0]);
            break;
        case "copy-widget-pv-values":
            g_widgets1.getChannelsManager().copyWidgetChannelValues((subcommand as string[])[0]);
            break;
        case "copy-all-pv-values":
            g_widgets1.getChannelsManager().copyAllChannelValues();
            break;
        case "copy-all-pv-names":
            g_widgets1.getChannelsManager().copyAllChannelNames();
            break;
        case "duplicate-display":
            g_widgets1.getWidgetCreator().duplicateDisplay();
            break;
        case "probe":
            g_widgets1.getUtilityWindows().openProbeWindow(subcommand as string[]);
            break;
        case "pv-table":
            g_widgets1.getUtilityWindows().openPvTableWindow(subcommand as string[]);
            break;
        case "pv-monitor":
            g_widgets1.getUtilityWindows().openPvMonitorWindow(subcommand as string[]);
            break;
        case "file-browser":
            g_widgets1.getUtilityWindows().openFileBrowserWindow(subcommand as [string, boolean]);
            break;
        case "data-viewer":
            g_widgets1.getUtilityWindows().openDataViewerWindow(subcommand as string[]);
            break;
        case "terminal":
            g_widgets1.getUtilityWindows().openTerminalWindow();
            break;
        case "channel-graph":
            g_widgets1.getUtilityWindows().openChannelGraphWindow(subcommand as string[]);
            break;
        case "seq-graph":
            g_widgets1.getUtilityWindows().openSeqGraphWindow();
            break;
        case "calculator":
            g_widgets1.getUtilityWindows().openCalculatorWindow();
            break;
        case "help":
            g_widgets1.getUtilityWindows().openHelpWindow();
            break;
    }
};
