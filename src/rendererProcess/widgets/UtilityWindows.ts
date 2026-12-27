import { isAbsoluteFilePath } from "../../common/filePath";
import type { IpcDispWinToMainProc } from "../../common/types/IpcEventArgType";
import { findFirstChannelName } from "../channel/findFirstChannelName";
import { findStartFolder } from "./FileBrowser/findStartFolder";
import type { WidgetsManager } from "./WidgetsManager";

type type_open_request = IpcDispWinToMainProc["create-utility-display-window"];

/**
 * Open utility windows (Probe, PV Monitor, PV Table, Data Viewer, etc.) from a display.
 *
 * Owned by {@link WidgetsManager}, which creates it and exposes it through
 * {@link WidgetsManager.getUtilityWindows}.
 */
export class UtilityWindows {
    private readonly _widgetsManager: WidgetsManager;

    /**
     * Create a utility-window opener backed by the supplied widget registry.
     *
     * @param widgetsManager Manager used for widget lookup and access to the display root.
     */
    constructor(widgetsManager: WidgetsManager) {
        this._widgetsManager = widgetsManager;
    }

    /**
     * Return the manager used by this utility-window opener.
     *
     * @returns The manager supplied to the constructor.
     */
    getWidgetsManager = (): WidgetsManager => {
        return this._widgetsManager;
    };

    private getRoot = () => this.getWidgetsManager().getRoot();

    /** Ask the main process to open a utility window. */
    private open = (utilityType: type_open_request["utilityType"], utilityOptions: type_open_request["utilityOptions"]) => {
        const displayWindowClient = this.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("create-utility-display-window", {
            utilityType,
            utilityOptions,
            windowId: displayWindowClient.getWindowId(),
        });
    };

    /** The channel names of the clicked widget. There are none for the Canvas or without a widget. */
    private getChannelNames = (widgetKeys: string[]): string[] => {
        const widget = widgetKeys.length > 0 ? this.getWidgetsManager().getBaseWidget(widgetKeys[0]) : undefined;
        return widget?.getChannelNames() ?? [];
    };

    /** For a window that shows one channel: the first one of the clicked widget, or none. */
    private getFirstChannelName = (widgetKeys: string[]): string[] => {
        const channelName = findFirstChannelName(this.getChannelNames(widgetKeys));
        return channelName === "" ? [] : [channelName];
    };

    // ---------------------------- Open utility windows -----------------------------
    //
    // They are invoked in a regular display window. The first widget key is the widget on
    // which the menu was opened, the new window shows the first channel of this widget.

    /** @param channelName The channel to probe when no widget is given. */
    openProbeWindow = (widgetKeys: string[] = [], channelName?: string) => {
        this.open("Probe", { channelNames: widgetKeys.length === 0 && channelName !== undefined ? [channelName] : this.getFirstChannelName(widgetKeys) });
    };

    openPvMonitorWindow = (widgetKeys: string[]) => {
        this.open("PvMonitor", { channelNames: this.getFirstChannelName(widgetKeys) });
    };

    openFileBrowserWindow = (data: [string, boolean]) => {
        const displayWindowClient = this.getRoot().getDisplayWindowClient();
        const [inputPath, modal] = data;
        this.open("FileBrowser", {
            path: isAbsoluteFilePath(inputPath) ? inputPath : findStartFolder(displayWindowClient),
            parentDisplayWindowId: displayWindowClient.getWindowId(),
            modal: modal,
        });
    };

    /**
     * Show the given channels, or all channels of the widget, or all channels of the
     * display when no widget is given.
     */
    openPvTableWindow = (widgetKeys: string[] | null | undefined, inputChannelNames: string[] | undefined = undefined) => {
        const channelNames = inputChannelNames
            ?? (widgetKeys ? this.getChannelNames(widgetKeys) : [...this.getRoot().getChannelsManager().getChannels().keys()]);
        this.open("PvTable", { channelNames: [...new Set(channelNames)] });
    };

    openDataViewerWindow = (widgetKeys: string[]) => {
        this.open("DataViewer", { channelNames: this.getFirstChannelName(widgetKeys) });
    };

    // in web mode, it reads the file on server, not the local computer
    openTextEditorWindow = (options: {
        displayWindowId: string, // for showing the error message
        widgetKey: string,
        fileName: string, // practically the only info that we need, because we are going to open it in a new window
        manualOpen: boolean,  // do not show dialog
        openNewWindow: boolean, // open in new TextEditor window
        fileContent: string,
    }) => {
        this.open("TextEditor", options);
    };

    openTerminalWindow = () => {
        this.open("Terminal", {});
    };

    /**
     * Try to get the channel name from widget. If the widget does not hold a channel, then use the provided channel name.
     */
    openChannelGraphWindow = (widgetKeys: string[] = [], channelName: string = "") => {
        const [graphChannelName = channelName] = this.getFirstChannelName(widgetKeys);
        this.open("ChannelGraph", { channelNames: graphChannelName === "" ? [] : [graphChannelName] });
    };

    openSeqGraphWindow = () => {
        this.open("SeqGraph", {});
    };

    openCalculatorWindow = () => {
        this.open("Calculator", {});
    };

    openHelpWindow = () => {

        const mainProcessMode = this.getRoot().getDisplayWindowClient().getMainProcessMode();

        if (mainProcessMode === "desktop") {
            const url = "file://${tdm_root}/dist/webpack/HelpWindow.html";
            this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("open-webpage",
                {
                    url: url
                }
            );
        } else {
            const currentSite = this.getRoot().getDisplayWindowClient().getWebPath();
            const httpScheme = window.location.protocol;
            const helpWindowUrl = `${httpScheme}//${currentSite}/HelpWindow.html`;
            window.open(helpWindowUrl, "_blank", "noopener,noreferrer");
        }
    };
}
