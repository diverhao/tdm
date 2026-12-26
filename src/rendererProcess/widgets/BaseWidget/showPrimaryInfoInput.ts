import type { EmbeddedDisplay } from "../EmbeddedDisplay/EmbeddedDisplay";
import type { MediaSidebar } from "../Media/MediaSidebar";
import type { BaseWidget } from "./BaseWidget";

/** The widgets whose most important setting is the first channel name */
const channelNameWidgets = [
    "Arc",
    "BinaryImage",
    "BooleanButton",
    "ByteMonitor",
    "CheckBox",
    "ChoiceButton",
    "ComboBox",
    "LED",
    "LEDMultiState",
    "Meter",
    "Polyline",
    "RadioButton",
    "Rectangle",
    "ScaledSlider",
    "SlideButton",
    "Spinner",
    "Symbol",
    "Tank",
    "TextEntry",
    "TextSymbol",
    "TextUpdate",
    "Thermometer",
];

/**
 * A widget was double clicked: show a large input for its most important setting, which is the text, the file name
 * or the channel name. An EmbeddedDisplay opens the display of the selected tab instead.
 */
export const showPrimaryInfoInput = (widget: BaseWidget) => {
    const sidebar = widget.getSidebar();
    if (sidebar === undefined || widget.getNumSelectedWidgetsOnMouseDown() !== 1) {
        return;
    }

    const showInput = (value: string, readableText: string, updater: (newValue: string) => void) => {
        sidebar.getSidebarLargeInput().createElement(value, undefined, readableText, updater, true);
    };

    // not from the widget key: an ErrorBox keeps the key of the widget that it replaces
    const widgetType = widget.getType();
    if (widgetType === "Label" || widgetType === "ActionButton") {
        showInput(widget.getText()["text"], "label text", (newValue) => {
            const sidebarText = sidebar.getSidebarText();
            sidebarText.setStr(newValue);
            sidebarText.updateWidget(undefined, newValue);
        });
    } else if (widgetType === "Media") {
        showInput(widget.getText()["fileName"], "file name", (newValue) => {
            const sidebarMediaOpenFile = (sidebar as MediaSidebar).getSidebarMediaOpenFile();
            sidebarMediaOpenFile.setFileName(newValue);
            sidebarMediaOpenFile.updateWidget(undefined, newValue);
        });
    } else if (channelNameWidgets.includes(widgetType)) {
        showInput(widget.getChannelNamesLevel0()[0] ?? "", "channel name", (newValue) => {
            const sidebarChannelName = sidebar.getSidebarChannelName();
            sidebarChannelName.updateWidget(undefined, newValue);
            sidebarChannelName.setChannelName(newValue);
        });
    } else if (widgetType === "EmbeddedDisplay") {
        const embeddedDisplay = widget as unknown as EmbeddedDisplay;
        embeddedDisplay.openChildTdlFile(embeddedDisplay.getSelectedTab());
    }
};
