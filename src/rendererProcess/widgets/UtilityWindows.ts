import path from "path";
import { Log } from "../../common/Log";
import { BaseWidget } from "./BaseWidget/BaseWidget";
import type { WidgetsManager } from "./WidgetsManager";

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

    // ---------------------------- Open utility windows -----------------------------

    // invoked in the regular display window
    // (1) obtain the widget that the right click occurs
    // (2) obtain the channel names in this widget
    // (3) tell main process to create a Probe browser window
    // (4) if the widgetKeys is empty, the returned channelNames is empty
    openProbeWindow = (widgetKeys: string[] = [], channelName?: string) => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();
        if (widgetKeys.length === 0 && channelName !== undefined) {
            let toBeOpenedChannelNames = [];
            if (channelName !== undefined) {
                toBeOpenedChannelNames.push(channelName);
            }
            // (3)
            // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
            this.getRoot()
                .getDisplayWindowClient()
                .getIpcManager()
                .sendFromRendererProcess("create-utility-display-window",
                    {
                        utilityType: "Probe",
                        utilityOptions: { channelNames: toBeOpenedChannelNames },
                        windowId: displayWindowId,
                    }
                );
            // } else {
            //     // web mode
            //     const currentSite = `https://${window.location.host}/`;

            //     this.getRoot()
            //         .getDisplayWindowClient()
            //         .getIpcManager()
            //         .sendPostRequestCommand("create-utility-display-window", {
            //             utilityType: "Probe",
            //             utilityOptions: { channelNames: toBeOpenedChannelNames },
            //         })
            //         .then((response: any) => {
            //             // decode string
            //             return response.json();
            //         })
            //         .then((data) => {
            //             const ipcServerPort = data["ipcServerPort"];
            //             const displayWindowId = data["displayWindowId"];
            //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
            //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
            //         });
            // }
            return;
        }
        else {
            // (1)
            const widgetKey = widgetKeys[0];
            let widget = undefined;
            try {
                widget = this.getWidgetsManager().getWidget(widgetKey, true);
            } catch (e) {
                Log.error(e);
            }
            if (widget !== undefined && widget instanceof BaseWidget) {
                // (2)
                const channelNames = widget.getChannelNames();
                let channelName = channelNames[0];
                // it is a one-element string array
                let toBeOpenedChannelNames = [];
                if (channelName !== undefined) {
                    toBeOpenedChannelNames.push(channelName);
                }
                // (3)
                // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
                this.getRoot()
                    .getDisplayWindowClient()
                    .getIpcManager()
                    .sendFromRendererProcess("create-utility-display-window",
                        {
                            utilityType: "Probe",
                            utilityOptions: { channelNames: toBeOpenedChannelNames },
                            windowId: displayWindowId,
                        }
                    );
                // } else {
                //     const currentSite = `https://${window.location.host}/`;

                //     this.getRoot()
                //         .getDisplayWindowClient()
                //         .getIpcManager()
                //         .sendPostRequestCommand("create-utility-display-window", {
                //             utilityType: "Probe",
                //             utilityOptions: { channelNames: toBeOpenedChannelNames },
                //         })
                //         .then((response: any) => {
                //             // decode string
                //             return response.json();
                //         })
                //         .then((data) => {
                //             const ipcServerPort = data["ipcServerPort"];
                //             const displayWindowId = data["displayWindowId"];
                //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
                //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
                //         });
                // }
            } else {
                // (4)
                // this.getRoot()
                // 	.getDisplayWindowClient()
                // 	.getIpcManager()
                // 	.sendFromRendererProcess("create-utility-display-window", "Probe", { channelNames: [] });

                // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
                this.getRoot()
                    .getDisplayWindowClient()
                    .getIpcManager()
                    .sendFromRendererProcess("create-utility-display-window",
                        {
                            utilityType: "Probe",
                            utilityOptions: { channelNames: [] },
                            windowId: displayWindowId,
                        }
                    );
                // } else {
                //     const currentSite = `https://${window.location.host}/`;

                //     this.getRoot()
                //         .getDisplayWindowClient()
                //         .getIpcManager()
                //         .sendPostRequestCommand("create-utility-display-window", {
                //             utilityType: "Probe",
                //             utilityOptions: { channelNames: [] },
                //         })
                //         .then((response: any) => {
                //             // decode string
                //             return response.json();
                //         })
                //         .then((data) => {
                //             const ipcServerPort = data["ipcServerPort"];
                //             const displayWindowId = data["displayWindowId"];
                //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
                //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
                //         });
                // }
            }
        }
    };

    openPvMonitorWindow = (widgetKeys: string[]) => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();

        // (1)
        const widgetKey = widgetKeys[0];
        let widget = undefined;
        try {
            widget = this.getWidgetsManager().getWidget(widgetKey, true);
        } catch (e) {
            Log.error(e);
        }
        if (widget !== undefined && widget instanceof BaseWidget) {
            // (2)
            const channelNames = widget.getChannelNames();
            let channelName = channelNames[0];
            // it is a one-element string array
            let toBeOpenedChannelNames = [];
            if (channelName !== undefined) {
                toBeOpenedChannelNames.push(channelName);
            }
            // (3)
            // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
            this.getRoot()
                .getDisplayWindowClient()
                .getIpcManager()
                .sendFromRendererProcess("create-utility-display-window",
                    {
                        utilityType: "PvMonitor",
                        utilityOptions: { channelNames: toBeOpenedChannelNames },
                        windowId: displayWindowId,
                    }
                );
            // } else {
            //     const currentSite = `https://${window.location.host}/`;

            //     this.getRoot()
            //         .getDisplayWindowClient()
            //         .getIpcManager()
            //         .sendPostRequestCommand("create-utility-display-window", {
            //             utilityType: "PvMonitor",
            //             utilityOptions: { channelNames: toBeOpenedChannelNames },
            //         })
            //         .then((response: any) => {
            //             // decode string
            //             return response.json();
            //         })
            //         .then((data) => {
            //             const ipcServerPort = data["ipcServerPort"];
            //             const displayWindowId = data["displayWindowId"];
            //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
            //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
            //         });
            // }
        } else {
            // (4)
            // this.getRoot()
            // 	.getDisplayWindowClient()
            // 	.getIpcManager()
            // 	.sendFromRendererProcess("create-utility-display-window", "Probe", { channelNames: [] });

            // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
            this.getRoot()
                .getDisplayWindowClient()
                .getIpcManager()
                .sendFromRendererProcess("create-utility-display-window",
                    {
                        utilityType: "PvMonitor",
                        utilityOptions: { channelNames: [] },
                        windowId: displayWindowId,
                    }
                );
            // } else {
            //     const currentSite = `https://${window.location.host}/`;

            //     this.getRoot()
            //         .getDisplayWindowClient()
            //         .getIpcManager()
            //         .sendPostRequestCommand("create-utility-display-window", {
            //             utilityType: "PvMonitor",
            //             utilityOptions: { channelNames: [] },
            //         })
            //         .then((response: any) => {
            //             // decode string
            //             return response.json();
            //         })
            //         .then((data) => {
            //             const ipcServerPort = data["ipcServerPort"];
            //             const displayWindowId = data["displayWindowId"];
            //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
            //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
            //         });
            // }
        }
    };

    openFileBrowserWindow = (data: [string, boolean]) => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();

        // priority:
        // the valid input path variable which should be an absolute path
        // this tdl file's path
        // the first absolute default TDL file path
        // the first absolute default search path
        // HOME folder
        const [inputPath, modal] = data;
        let openPath = "";

        // try input path
        try {
            const normalized = path.normalize(inputPath);
            if (typeof normalized === 'string' && normalized.length > 0 && path.isAbsolute(inputPath)) {
                openPath = inputPath;
            }
        } catch {
        }

        // try this TDL file's folder
        if (openPath === "") {
            const tdlFileName = this.getRoot().getDisplayWindowClient().getTdlFileName();
            if (tdlFileName !== "" && path.isAbsolute(tdlFileName)) {
                const tdlFilePath = path.dirname(tdlFileName);
                openPath = tdlFilePath;
            }
        }

        // try first absoluate default search path
        if (openPath === "") {
            const defaultTdlFiles = this.getRoot().getDisplayWindowClient().getProfileEntry("EPICS Custom Environment", "Default TDL Files");
            if (Array.isArray(defaultTdlFiles)) {
                for (const tdlFileName of defaultTdlFiles) {
                    if (tdlFileName !== "" && path.isAbsolute(tdlFileName)) {
                        const tdlFilePath = path.dirname(tdlFileName);
                        openPath = tdlFilePath;
                        break;
                    }
                }
            }
        }

        // try first absoluate default search path
        if (openPath === "") {
            const defaultSearchPaths = this.getRoot().getDisplayWindowClient().getProfileEntry("EPICS Custom Environment", "Default Search Paths");
            if (Array.isArray(defaultSearchPaths)) {
                for (const searchPath of defaultSearchPaths) {
                    if (path.isAbsolute(searchPath)) {
                        openPath = searchPath;
                        break;
                    }
                }
            }
        }

        // fall back to home dir
        if (openPath === "") {
            openPath = "$HOME"
        }

        this.getRoot()
            .getDisplayWindowClient()
            .getIpcManager()
            .sendFromRendererProcess("create-utility-display-window",
                {
                    utilityType: "FileBrowser",
                    utilityOptions: { path: openPath, parentDisplayWindowId: this.getRoot().getDisplayWindowClient().getWindowId(), modal: modal },
                    windowId: displayWindowId,
                }
            );
    };

    // invoked in the regular display window
    // (1) obtain the widget that the right click occurs
    // (2) obtain the channel names in this widget
    // (3) tell main process to create a Probe browser window
    // (4) if the widgetKeys is empty, the returned channelNames is empty
    openPvTableWindow = (widgetKeys: string[] | null | undefined, inputChannelNames: string[] | undefined = undefined) => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();

        let channelNames: string[] = [];
        if (inputChannelNames === undefined) {
            if (widgetKeys === null || widgetKeys === undefined) {
                for (let channelName of this.getRoot().getChannelsManager().getChannels().keys()) {
                    channelNames.push(channelName);
                }
            } else {
                try {
                    // (1)
                    const widgetKey = widgetKeys[0];
                    if (widgetKey === undefined) {
                        const errMsg = `Input variable should be a string array`;
                        throw new Error(errMsg);
                    }
                    // (2)
                    const widget = this.getWidgetsManager().getWidget(widgetKey, true);
                    if (!(widget instanceof BaseWidget)) {
                        const errMsg = `We are probing a non-BaseWidget`;
                        throw new Error(errMsg);
                    }
                    channelNames = [...widget.getChannelNames()];
                } catch (e) {
                    Log.error(e);
                }
            }
        } else {
            channelNames = inputChannelNames;
        }

        // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
        this.getRoot()
            .getDisplayWindowClient()
            .getIpcManager()
            .sendFromRendererProcess("create-utility-display-window",
                {
                    utilityType: "PvTable",
                    utilityOptions: { channelNames: [...new Set(channelNames)] },
                    windowId: displayWindowId,
                }
            );
        // } else {
        //     const currentSite = `https://${window.location.host}/`;
        //     this.getRoot()
        //         .getDisplayWindowClient()
        //         .getIpcManager()
        //         .sendPostRequestCommand("create-utility-display-window", {
        //             utilityType: "PvTable",
        //             utilityOptions: { channelNames: [...new Set(channelNames)] },
        //         })
        //         .then((response: any) => {
        //             // decode string
        //             return response.json();
        //         })
        //         .then((data) => {
        //             const ipcServerPort = data["ipcServerPort"];
        //             const displayWindowId = data["displayWindowId"];
        //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
        //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
        //         });
        // }
    };

    // invoked in the regular display window
    // (1) obtain the widget that the right click occurs
    // (2) obtain the channel names in this widget
    // (3) tell main process to create a Probe browser window
    // (4) if the widgetKeys is empty, the returned channelNames is empty
    openDataViewerWindow = (widgetKeys: string[]) => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();

        let channelNameArray: string[] = [];
        if (widgetKeys.length === 0) {
        } else {
            // (1)
            const widgetKey = widgetKeys[0];
            let widget = undefined;
            try {
                widget = this.getWidgetsManager().getWidget(widgetKey, true);
            } catch (e) {
                Log.error(e);
            }

            if (widget !== undefined && widget instanceof BaseWidget) {
                Log.debug("Create non-blank data viewer window");
                // (2)
                const channelNames = widget.getChannelNames();
                const channelName = channelNames[0];
                if (channelName !== undefined) {
                    // (3)
                    channelNameArray = [channelName];
                } else {
                }
            } else {
                // (4)
            }
        }

        // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
        this.getRoot()
            .getDisplayWindowClient()
            .getIpcManager()
            .sendFromRendererProcess("create-utility-display-window",
                {
                    utilityType: "DataViewer",
                    utilityOptions: { channelNames: channelNameArray },
                    windowId: displayWindowId,
                }
            );
        // } else {
        //     const currentSite = `https://${window.location.host}/`;
        //     this.getRoot()
        //         .getDisplayWindowClient()
        //         .getIpcManager()
        //         .sendPostRequestCommand("create-utility-display-window", {
        //             utilityType: "DataViewer",
        //             utilityOptions: { channelNames: channelNameArray },
        //         })
        //         .then((response: any) => {
        //             // decode string
        //             return response.json();
        //         })
        //         .then((data) => {
        //             const ipcServerPort = data["ipcServerPort"];
        //             const displayWindowId = data["displayWindowId"];
        //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
        //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
        //         });
        // }
    };


    // invoked in the regular display window
    // (1) obtain the widget that the right click occurs
    // (2) obtain the channel names in this widget
    // (3) tell main process to create a Probe browser window
    // (4) if the widgetKeys is empty, the returned channelNames is empty
    openTextEditorWindow = (options: {
        displayWindowId: string, // for showing the error message
        widgetKey: string,
        fileName: string, // practically the only info that we need, because we are going to open it in a new window
        manualOpen: boolean,  // do not show dialog
        openNewWindow: boolean, // open in new TextEditor window
        fileContent: string,
    }) => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();

        // in web mode, it reads the file on server, not the local computer
        // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "web") {
        //     const currentSite = `https://${window.location.host}/`;
        //     this.getRoot()
        //         .getDisplayWindowClient()
        //         .getIpcManager()
        //         .sendPostRequestCommand("create-utility-display-window", {
        //             utilityType: "TextEditor",
        //             utilityOptions: options,
        //         })
        //         .then((response: any) => {
        //             // decode string
        //             return response.json();
        //         })
        //         .then((data) => {
        //             const ipcServerPort = data["ipcServerPort"];
        //             const displayWindowId = data["displayWindowId"];
        //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
        //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
        //         });
        //     return;
        // } else if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
        this.getRoot()
            .getDisplayWindowClient()
            .getIpcManager()
            .sendFromRendererProcess("create-utility-display-window",
                {
                    utilityType: "TextEditor",
                    utilityOptions: options,
                    windowId: displayWindowId,
                }
            );
        // }
    };

    openTerminalWindow = () => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();

        // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
        this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("create-utility-display-window",
            {
                utilityType: "Terminal",
                utilityOptions: {},
                windowId: displayWindowId,
            }
        );
        // } else {
        //     const currentSite = `https://${window.location.host}/`;
        //     this.getRoot()
        //         .getDisplayWindowClient()
        //         .getIpcManager()
        //         .sendPostRequestCommand("create-utility-display-window", {
        //             utilityType: "Terminal",
        //             utilityOptions: {},
        //         })
        //         .then((response: any) => {
        //             // decode string
        //             return response.json();
        //         })
        //         .then((data) => {
        //             const ipcServerPort = data["ipcServerPort"];
        //             const displayWindowId = data["displayWindowId"];
        //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
        //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
        //         });
        // }
    };

    /**
     * Try to get the channel name from widget. If the widget does not hold a channel, then use the provided channel name.
     */
    openChannelGraphWindow = (widgetKeys: string[] | undefined = undefined, channelName: string | undefined = undefined) => {
        if (channelName === undefined) {
            channelName = "";
        }
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();


        let options = {};

        if (widgetKeys?.length === 0 || widgetKeys === undefined) {

        } else {
            const widgetKey = widgetKeys[0];
            let widget = undefined;
            try {
                widget = this.getWidgetsManager().getWidget(widgetKey, true);
            } catch (e) {
                Log.error(e);
            }
            if (widget !== undefined && widget instanceof BaseWidget) {
                const channelNames = widget.getChannelNames();
                channelName = channelNames[0];
            }
        }

        if (channelName !== "") {
            options = {
                channelNames: [channelName],
            }
        } else {
            options = {
                channelNames: [],
            }
        }


        // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
        this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("create-utility-display-window",
            {
                utilityType: "ChannelGraph",
                utilityOptions: options,
                windowId: displayWindowId,
            }
        );
        // } else {
        //     const currentSite = `https://${window.location.host}/`;
        //     this.getRoot()
        //         .getDisplayWindowClient()
        //         .getIpcManager()
        //         .sendPostRequestCommand("create-utility-display-window", {
        //             utilityType: "ChannelGraph",
        //             utilityOptions: options,
        //         })
        //         .then((response: any) => {
        //             // decode string
        //             return response.json();
        //         })
        //         .then((data) => {
        //             const ipcServerPort = data["ipcServerPort"];
        //             const displayWindowId = data["displayWindowId"];
        //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
        //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
        //         });
        // }

    };


    openSeqGraphWindow = () => {
        let options = {};
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();


        // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
        this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("create-utility-display-window",
            {
                utilityType: "SeqGraph",
                utilityOptions: options,
                windowId: displayWindowId,
            }
        );
        // } else {
        //     const currentSite = `https://${window.location.host}/`;
        //     this.getRoot()
        //         .getDisplayWindowClient()
        //         .getIpcManager()
        //         .sendPostRequestCommand("create-utility-display-window", {
        //             utilityType: "ChannelGraph",
        //             utilityOptions: options,
        //         })
        //         .then((response: any) => {
        //             // decode string
        //             return response.json();
        //         })
        //         .then((data) => {
        //             const ipcServerPort = data["ipcServerPort"];
        //             const displayWindowId = data["displayWindowId"];
        //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
        //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
        //         });
        // }

    };

    openCalculatorWindow = () => {
        const displayWindowId = this.getRoot().getDisplayWindowClient().getWindowId();

        // this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("create-utility-display-window", "Calculator", {});
        // if (this.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop" || this.getRoot().getDisplayWindowClient().getMainProcessMode() === "ssh-client") {
        this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("create-utility-display-window",
            {
                utilityType: "Calculator",
                utilityOptions: {},
                windowId: displayWindowId,
            }
        );
        // } else {
        //     const currentSite = `https://${window.location.host}/`;
        //     this.getRoot()
        //         .getDisplayWindowClient()
        //         .getIpcManager()
        //         .sendPostRequestCommand("create-utility-display-window", {
        //             utilityType: "Calculator",
        //             utilityOptions: {},
        //         })
        //         .then((response: any) => {
        //             // decode string
        //             return response.json();
        //         })
        //         .then((data) => {
        //             const ipcServerPort = data["ipcServerPort"];
        //             const displayWindowId = data["displayWindowId"];
        //             // window.open(`${currentSite}DisplayWindow.html?ipcServerPort=${ipcServerPort}&displayWindowId=${displayWindowId}`);
        //             window.open(`${currentSite}DisplayWindow.html?displayWindowId=${displayWindowId}`);
        //         });
        // }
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