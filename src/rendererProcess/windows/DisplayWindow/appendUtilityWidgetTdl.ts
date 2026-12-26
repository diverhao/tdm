import { type_tdl } from "../../../common/GlobalVariables";
import type { type_utilityWindowType } from "../../../common/types/type_utilityWindow";
import { lastSecondCountChannelName } from "../../global/GlobalVariables";
import { DataViewer } from "../../widgets/DataViewer/DataViewer";
import { FileConverter } from "../../widgets/FileConverter/FileConverter";
import { LogViewer } from "../../widgets/LogViewer/LogViewer";
import { ProfilesViewer } from "../../widgets/ProfilesViewer/ProfilesViewer";
import { PvTable } from "../../widgets/PvTable/PvTable";
import { TdlViewer } from "../../widgets/TdlViewer/TdlViewer";
import { TextEditor } from "../../widgets/TextEditor/TextEditor";
import { Calculator } from "../../widgets/Calculator/Calculator";
import { ChannelGraph } from "../../widgets/ChannelGraph/ChannelGraph";
import { SeqGraph } from "../../widgets/SeqGraph/SeqGraph";
import { FileBrowser } from "../../widgets/FileBrowser/FileBrowser";
import { CaSnooper } from "../../widgets/CaSnooper/CaSnooper";
import { Talhk } from "../../widgets/Talhk/Talhk";
import { Casw } from "../../widgets/Casw/Casw";
import { PvMonitor } from "../../widgets/PvMonitor/PvMonitor";
import { Probe } from "../../widgets/Probe/Probe";

/**
 * Append the widget of a utility window, for example Probe, to the tdl of a blank display
 *
 * @param utilityOptions what the window should show, each widget has its own options
 */
export const appendUtilityWidgetTdl = (
    tdl: type_tdl,
    utilityType: type_utilityWindowType,
    utilityOptions: Record<string, any>
) => {
    if (utilityType === "Probe") {
        const widgetTdl = Probe.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        const style = widgetTdl.style;
        style.boxSizing = "border-box";
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 255, 255, 1)";
    } else if (utilityType === "PvMonitor") {
        const widgetTdl = PvMonitor.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.padding = "20px";
        widgetTdl.style.paddingRight = "0px";
        widgetTdl.text.alarmBorder = false;
        widgetTdl.style.borderWidth = 0;
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 255, 255, 1)";
    } else if (utilityType === "PvTable") {
        // todo: this window should not be editable, in editing mode, it is a mess
        const widgetTdl = PvTable.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.padding = 20;
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 255, 255, 1)";
    } else if (utilityType === "DataViewer") {
        // todo: this window should not be editable, in editing mode, it is a mess
        const widgetTdl = DataViewer.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.text.singleWidget = true;
        widgetTdl.style.width = window.innerWidth;
        widgetTdl.style.height = window.innerHeight;
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.borderWidth = 0;
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 255, 255, 1)";
    } else if (utilityType === "ProfilesViewer") {
        const widgetTdl = ProfilesViewer.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;

        // ProfilesViewer has a DataViewer
        const widgetTdl2 = DataViewer.generateDefaultTdl();
        const widgetKey2 = widgetTdl2.widgetKey;
        // will be lively updated upon window resize and view switch
        widgetTdl2.style.width = 666;
        widgetTdl2.style.height = 333;
        widgetTdl2.channelNames = [`${lastSecondCountChannelName}=0`];
        widgetTdl2.text["title"] = "";

        // the first widget is the one that fills the window, see DisplayWindowEvent
        tdl[widgetKey] = widgetTdl;
        tdl[widgetKey2] = widgetTdl2;

        tdl["Canvas"].style.backgroundColor = "rgba(255, 255, 255, 1)";
    } else if (utilityType === "LogViewer") {
        const widgetTdl = LogViewer.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.padding = "20px";
        widgetTdl.style.paddingRight = "0px";
        widgetTdl.text.alarmBorder = false;
        widgetTdl.style.borderWidth = 0;
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 255, 255, 1)";
    } else if (utilityType === "TdlViewer") {
        const widgetTdl = TdlViewer.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 0, 255, 1)";
    } else if (utilityType === "TextEditor") {
        const widgetTdl = TextEditor.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = window.innerWidth;
        widgetTdl.style.height = window.innerHeight;
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 0, 255, 1)";
    } else if (utilityType === "FileConverter") {
        const widgetTdl = FileConverter.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.padding = 20;
        tdl[widgetKey] = widgetTdl;
        tdl["Canvas"].style.backgroundColor = "rgba(255, 0, 255, 1)";
    } else if (utilityType === "Terminal") {
        // // default size is 100%
        // const widgetTdl = Terminal.generateWidgetTdl(utilityOptions);
        // const widgetKey = widgetTdl.widgetKey;
        // // widgetTdl.text.singleWidget = true;
        // // widgetTdl.style.boxSizing = "border-box";
        // // widgetTdl.style["top"] = 0;
        // tdl[widgetKey] = widgetTdl;
        // tdl["Canvas"].style.backgroundColor = "rgba(0, 0, 0, 1)";
    } else if (utilityType === "Calculator") {
        const widgetTdl = Calculator.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = window.innerWidth;
        widgetTdl.style.height = window.innerHeight;
        tdl[widgetKey] = widgetTdl;
    } else if (utilityType === "ChannelGraph") {
        // default size is 100%
        const widgetTdl = ChannelGraph.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = window.innerWidth;
        widgetTdl.style.height = window.innerHeight;
        tdl[widgetKey] = widgetTdl;
    } else if (utilityType === "SeqGraph") {
        // default size is 100%
        const widgetTdl = SeqGraph.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        tdl[widgetKey] = widgetTdl;
    } else if (utilityType === "FileBrowser") {
        // default size is 100%
        const widgetTdl = FileBrowser.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        tdl[widgetKey] = widgetTdl;
    } else if (utilityType === "CaSnooper") {
        // default size is 100%
        const widgetTdl = CaSnooper.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.padding = "20px";

        const widgetTdl2 = DataViewer.generateDefaultTdl();
        const widgetKey2 = widgetTdl2.widgetKey;
        // will be lively updated upon window resize and view switch
        widgetTdl2.style.width = 666;
        widgetTdl2.style.height = 333;
        widgetTdl2.channelNames = [`${lastSecondCountChannelName}=0`];
        widgetTdl2.text["title"] = "# of packets / s";

        tdl[widgetKey] = widgetTdl;
        tdl[widgetKey2] = widgetTdl2;
    } else if (utilityType === "Talhk") {
        // default size is 100%
        const widgetTdl = Talhk.generateWidgetTdl(utilityOptions); // set server address from utilityOptions
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        widgetTdl.style.boxSizing = "border-box";
        tdl["Canvas"].style.backgroundColor = "rgba(255, 255, 255, 1)";

        const widgetKey = widgetTdl.widgetKey;
        tdl[widgetKey] = widgetTdl;
    } else if (utilityType === "Casw") {
        // default size is 100%
        const widgetTdl = Casw.generateWidgetTdl(utilityOptions);
        const widgetKey = widgetTdl.widgetKey;
        widgetTdl.style.width = "100%";
        widgetTdl.style.height = "100%";
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.padding = "20px";

        // Casw has a DataViewer
        const widgetTdl2 = DataViewer.generateDefaultTdl();
        const widgetKey2 = widgetTdl2.widgetKey;
        // will be lively updated upon window resize and view switch
        widgetTdl2.style.width = 666;
        widgetTdl2.style.height = 333;
        widgetTdl2.channelNames = [`${lastSecondCountChannelName}=0`];
        widgetTdl2.text["title"] = "# of packets / second";

        // the first widget is the one that fills the window, see DisplayWindowEvent
        tdl[widgetKey] = widgetTdl;
        tdl[widgetKey2] = widgetTdl2;
    }
};
