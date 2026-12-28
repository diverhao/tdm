import { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { DisplayWindowAgent } from "./DisplayWindowAgent";

type type_menuItem = Electron.MenuItemConstructorOptions;
type type_contextMenuCommand = IpcMainProcToDispWin["context-menu-command"];

const separator: type_menuItem = { type: "separator" };

/** The utility windows with runtime settings. They are never edited, but their settings can be saved in operating mode. */
const savableUtilityWidgets = ["DataViewer", "Probe", "ChannelGraph", "PvTable", "PvMonitor", "SeqGraph"];
/** They have no state, so there is nothing to save. */
const statelessUtilityWidgets = ["LogViewer", "CaSnooper", "Casw", "Calculator", "ProfilesViewer", "Help", "FileConverter", "Terminal"];
const statefulUtilityWidgets = ["PvMonitor", "TextEditor"];
/** Widgets that send their own menu entries */
const widgetsWithMenuTexts = ["LogViewer", "PvMonitor", "CaSnooper", "Casw", "FileConverter", "Table"];
const widgetsWithSelectableText = ["TdlViewer", "TextEditor", "ProfilesViewer", "LogViewer", "CaSnooper", "Casw", "Canvas", "SeqGraph"];

const includesAny = (widgetType: string, otherTypes: string[]) => otherTypes.some(otherType => widgetType.includes(otherType));

/**
 * The native context menu of a display window in desktop mode. <br>
 *
 * It is a main process class. The menu is requested by the mouse down event on the display window via IPC message. <br>
 *
 * The context menu in web mode is drawn by the ContextMenu class in the renderer process.
 */
export class ContextMenuDesktop {
    private readonly _displayWindowAgent: DisplayWindowAgent;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

    /**
     * Create the menu for one popup.
     *
     * @param mode "operating", any other value means editing
     * @param widgetKeys in editing mode: the selected widgets or "Canvas" <br>
     *                   in operating mode: the widget that the right button is clicked on or "Canvas"
     * @param options what the renderer process knows about the clicked element, e.g. if text is selected
     */
    getTemplate = (mode: string, widgetKeys: string[], options: Record<string, any>): type_menuItem[] => {
        const isCanvas = widgetKeys[0] === "Canvas";
        if (mode !== "operating") {
            return isCanvas ? this.createEditingCanvasMenu() : this.createEditingWidgetMenu();
        }

        const widgetKey = widgetKeys.length === 1 ? widgetKeys[0] : undefined;
        // a file can give any key to a widget
        const widgetType: string | undefined = options["widgetType"] ?? widgetKey;
        const hiddenLabels = this.getHiddenLabels(isCanvas ? undefined : widgetType);
        const items = this.createOperatingMenu(isCanvas ? undefined : widgetKeys)
            .filter(({ label }) => label === undefined || !hiddenLabels.includes(label));
        if (widgetKey === undefined || widgetType === undefined) {
            return items;
        }
        return [
            ...this.createWidgetSpecificItems(widgetKey, widgetType, options),
            ...this.createSaveSettingsItems(widgetType),
            ...items,
        ];
    };

    /** The entries of the operating menu that make no sense for this window or widget. */
    private getHiddenLabels = (widgetType: string | undefined): string[] => {
        const result: string[] = [];
        // a utility window can be editable, this only means that its settings can be saved
        if (!this.getDisplayWindowAgent().isEditable() || this.getDisplayWindowAgent().isUtilityWindow()) {
            result.push("Edit Display");
        }
        if (!this.getDisplayWindowAgent().isReloadable()) {
            result.push("Reload Display");
        }
        if (widgetType === undefined) {
            return result;
        }
        if (includesAny(widgetType, statelessUtilityWidgets)) {
            result.push("Reload Display", "Save Display As", "Duplicate Display", "Copy PV Names", "Copy PV Values");
        } else if (includesAny(widgetType, statefulUtilityWidgets)) {
            result.push("Reload Display", "Duplicate Display", "Copy PV Names", "Copy PV Values");
        }
        return result;
    };

    private isSavableUtilityWidget = (widgetType: string): boolean => {
        return this.getDisplayWindowAgent().isUtilityWindow() && includesAny(widgetType, savableUtilityWidgets);
    };

    private createSaveSettingsItems = (widgetType: string): type_menuItem[] => {
        if (!this.isSavableUtilityWidget(widgetType) || !this.getDisplayWindowAgent().isEditable()) {
            return [];
        }
        return [this.commandItem("Save Display", { command: "save-display" }, "CmdOrCtrl+s")];
    };

    // ------------------------- single items -------------------------

    /** An entry that is handled in the display window */
    private commandItem = (label: string, command: type_contextMenuCommand, accelerator?: string): type_menuItem => {
        return this.actionItem(label, () => this.getDisplayWindowAgent().sendFromMainProcess("context-menu-command", command), accelerator);
    };

    /** An entry that is handled by one widget */
    private widgetItem = (label: string, widgetKey: string, actionName: string): type_menuItem => {
        return this.actionItem(label, () => this.getDisplayWindowAgent().sendFromMainProcess("widget-specific-action", { widgetKey, actionName }));
    };

    private actionItem = (label: string, click: () => void, accelerator?: string): type_menuItem => {
        return accelerator === undefined ? { label, click } : { label, accelerator, click };
    };

    // ------------------------ shared entries ------------------------

    private createOpenItems = (): type_menuItem[] => [
        this.actionItem("Open Display", () => {
            // the user selects the file in a dialog, then the profile decides about the mode and the permission
            this.getDisplayWindowAgent().getDisplayWindowFile().openTdlFiles({
                tdlFileNames: undefined,
                mode: "operating",
                editable: true,
                macros: [],
                windowId: this.getDisplayWindowAgent().getId(),
            });
        }, "CmdOrCtrl+o"),
        this.commandItem("Open Display with File Browser", { command: "file-browser", subcommand: ["", true] }),
        this.actionItem("Create New Display", () => {
            this.getDisplayWindowAgent().getWindowAgentsManager().createBlankDisplayWindow(this.getDisplayWindowAgent().getId());
        }, "CmdOrCtrl+n"),
    ];

    private createWindowItems = (zoomLevels: number[]): type_menuItem[] => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        return [
            this.commandItem("Toggle Title", { command: "toggle-title" }, "CmdOrCtrl+t"),
            this.actionItem("Bring Up Main Window", () => {
                displayWindowAgent.sendFromMainProcess("bounce-back", { eventName: "bring-up-main-window", data: {} });
            }, "F2"),
            {
                label: `Zoom (${Math.round(displayWindowAgent.getZoomFactor() * 100)}%)`,
                submenu: zoomLevels.map(percent => this.actionItem(`${percent}%`, () => displayWindowAgent.setZoomFactor(percent / 100))),
            },
            separator,
            {
                label: "Take Screenshot",
                submenu: [
                    this.actionItem("Save to Image File", () => displayWindowAgent.takeScreenshot(), "F7"),
                    this.actionItem("Copy to Clipboard as Image", () => displayWindowAgent.takeScreenshotToClipboard(), "F6"),
                    this.actionItem("Auto Save to Folder", () => displayWindowAgent.takeScreenshotToFolder(), "F8"),
                    this.actionItem("Save to pdf File", () => displayWindowAgent.printToPdf()),
                    this.actionItem("Start to record video", () => displayWindowAgent.startRecordVideo()),
                ],
            },
            this.actionItem("Print", () => displayWindowAgent.print(), "CmdOrCtrl+p"),
            this.commandItem("Help", { command: "help" }, "F1"),
        ];
    };

    // ------------------------- editing mode -------------------------

    private createEditingCanvasMenu = (): type_menuItem[] => {
        const createWidgetMenu = (label: string, entries: ([string, string] | undefined)[]): type_menuItem => ({
            label: label,
            submenu: entries.map(entry => entry === undefined
                ? separator : this.commandItem(entry[0], { command: "create-widget", subcommand: entry[1] })),
        });

        return [
            this.commandItem("Execute Display", { command: "execute-display" }, "CmdOrCtrl+e"),
            this.commandItem("Save Display", { command: "save-display" }, "CmdOrCtrl+s"),
            this.commandItem("Save Display As", { command: "save-display-as" }, "CmdOrCtrl+Shift+s"),
            // in editing mode the shortcut of the operating menu duplicates the selected widgets
            this.commandItem("Duplicate Display", { command: "duplicate-display" }),
            this.commandItem("Reload Display", { command: "reload-display" }, "CmdOrCtrl+r"),
            this.commandItem("Show Display Contents", { command: "show-tdl-file-contents" }),
            separator,
            ...this.createOpenItems(),
            separator,
            createWidgetMenu("Create Static Widget", [
                ["Label", "label"],
                ["Polyline", "polyline"],
                ["Arc", "arc"],
                ["Rectangle", "rectangle"],
                ["Media", "media"],
            ]),
            createWidgetMenu("Create Monitor Widget", [
                ["Text Update", "text-update"],
                ["Meter", "meter"],
                ["Tank", "tank"],
                ["Thermometer", "thermometer"],
                undefined,
                ["LED", "led"],
                ["LED (Multi State)", "led-multi-state"],
                ["Byte Monitor", "byte-monitor"],
                undefined,
                ["Symbol", "symbol"],
                ["Text Symbol", "text-symbol"],
            ]),
            createWidgetMenu("Create Control Widget", [
                ["Text Entry", "text-entry"],
                ["Scaled Slider", "scaled-slider"],
                ["Spinner", "spinner"],
                // ["Thumb Wheel", "thumb-wheel"],
                undefined,
                ["Boolean Button", "boolean-button"],
                ["Slide Button", "slide-button"],
                ["Check Box", "check-box"],
                undefined,
                ["Choice Button", "choice-button"],
                ["Combo Box", "combo-box"],
                ["Radio Button", "radio-button"],
            ]),
            createWidgetMenu("Create Complex Widget", [
                ["Action Button", "action-button"],
                ["Embedded Display", "embedded-display"],
                ["Table", "table"],
                ["Repeater", "repeater"],
                ["Group", "group"],
                ["Binary Image", "binary-image"],
                ["Image", "image"],
                undefined,
                ["Probe", "probe"],
                ["Data Viewer", "data-viewer"],
                ["PV Monitor", "pv-monitor"],
                ["File Browser", "file-browser"],
                ["XY Plot", "xy-plot"],
                ["PV Table", "pv-table"],
                // ["Terminal", "terminal"],
                ["Calculator", "calculator"],
                ["Channel Graph", "channel-graph"],
                ["Seq Graph", "seq-graph"],
            ]),
            separator,
            this.commandItem("Undo", { command: "undo" }, "CmdOrCtrl+z"),
            this.commandItem("Redo", { command: "redo" }, "CmdOrCtrl+y"),
            this.commandItem("Paste Widgets", { command: "paste-widgets" }, "CmdOrCtrl+v"),
            this.commandItem("Select All Widgets", { command: "select-all-widgets" }, "CmdOrCtrl+a"),
            separator,
            ...this.createWindowItems([500, 250, 150, 100, 75, 50, 25]),
        ];
    };

    private createEditingWidgetMenu = (): type_menuItem[] => {
        const createArrangeMenu = (label: string, command: string, entries: [string, string][]): type_menuItem => ({
            label: label,
            submenu: entries.map(([entryLabel, subcommand]) => this.commandItem(entryLabel, { command, subcommand })),
        });

        return [
            this.commandItem("Copy Widgets", { command: "copy-widgets" }, "CmdOrCtrl+c"),
            this.commandItem("Cut Widgets", { command: "cut-widgets" }, "CmdOrCtrl+x"),
            this.commandItem("Paste Widgets", { command: "paste-widgets" }, "CmdOrCtrl+v"),
            this.commandItem("Delete Widgets", { command: "delete-widgets" }, "delete"),
            this.commandItem("Duplicate Widgets", { command: "duplicate-widgets" }, "CmdOrCtrl+d"),
            separator,
            this.commandItem("Group Widgets", { command: "group-widgets" }),
            this.commandItem("Ungroup Widgets", { command: "ungroup-widgets" }),
            separator,
            createArrangeMenu("Bring/Send Widgets to", "bring-widgets-to", [
                ["Bring to Front", "front"],
                ["Send to Back", "back"],
                ["Bring Forward", "forward"],
                ["Send Backward", "backward"],
            ]),
            createArrangeMenu("Align Widgets", "align-widgets", [
                ["Left", "left"],
                ["Center", "center"],
                ["Right", "right"],
                ["Top", "top"],
                ["Middle", "middle"],
                ["Bottom", "bottom"],
            ]),
            createArrangeMenu("Distribute Widgets", "distribute-widgets", [
                ["according to Left", "left"],
                ["according to Center", "center"],
                ["according to Right", "right"],
                ["according to Top", "top"],
                ["according to Middle", "middle"],
                ["according to Bottom", "bottom"],
            ]),
            createArrangeMenu("Match Widgets Size", "match-widgets-size", [
                ["to Average Width", "width"],
                ["to Average Height", "height"],
            ]),
            separator,
            this.commandItem("Help", { command: "help" }, "F1"),
        ];
    };

    // ------------------------ operating mode ------------------------

    /**
     * @param widgetKeys the clicked widget, `undefined` for the Canvas
     */
    private createOperatingMenu = (widgetKeys: string[] | undefined): type_menuItem[] => {
        const copyItems = widgetKeys === undefined ? [
            this.commandItem("Copy All PV Names", { command: "copy-all-pv-names" }),
            this.commandItem("Copy All PV Values", { command: "copy-all-pv-values" }),
        ] : [
            this.commandItem("Copy PV Names", { command: "copy-widget-pv-names", subcommand: widgetKeys }),
            this.commandItem("Copy PV Values", { command: "copy-widget-pv-values", subcommand: widgetKeys }),
        ];

        return [
            this.commandItem("Edit Display", { command: "edit-display" }, "CmdOrCtrl+e"),
            this.commandItem("Save Display As", { command: "save-display-as" }, "CmdOrCtrl+Shift+s"),
            this.commandItem("Duplicate Display", { command: "duplicate-display" }, "CmdOrCtrl+d"),
            this.commandItem("Reload Display", { command: "reload-display" }, "CmdOrCtrl+r"),
            this.commandItem("Show Display Contents", { command: "show-tdl-file-contents" }),
            separator,
            ...this.createOpenItems(),
            separator,
            ...copyItems,
            separator,
            // the tools open with the PVs of the widget
            this.commandItem("Probe", { command: "probe", subcommand: widgetKeys ?? [""] }),
            this.commandItem("PV Table", { command: "pv-table", subcommand: widgetKeys }),
            this.commandItem("PV Monitor", { command: "pv-monitor", subcommand: widgetKeys ?? [""] }),
            this.commandItem("Data Viewer", { command: "data-viewer", subcommand: widgetKeys ?? [] }),
            // this.commandItem("Terminal", { command: "terminal" }),
            this.commandItem("Calculator", { command: "calculator" }),
            this.commandItem("Channel Graph", { command: "channel-graph", subcommand: widgetKeys ?? [""] }),
            this.commandItem("Seq Graph", { command: "seq-graph" }),
            separator,
            ...this.createWindowItems([200, 150, 125, 100, 75, 50, 25]),
        ];
    };

    private createWidgetSpecificItems = (widgetKey: string, widgetType: string, options: Record<string, any>): type_menuItem[] => {
        const result: type_menuItem[] = [];

        // <input /> or <textarea /> element, show copy/paste/cut/redo/undo if they are focused
        if (options["inputElementFocused"] === true) {
            result.push(
                { label: "Copy", role: "copy", accelerator: "CmdOrCtrl+c" },
                { label: "Paste", role: "paste", accelerator: "CmdOrCtrl+v" },
                { label: "Cut", role: "cut", accelerator: "CmdOrCtrl+x" },
                { label: "Undo", role: "undo", accelerator: "CmdOrCtrl+z" },
                { label: "Redo", role: "redo", accelerator: "CmdOrCtrl+Shift+z" },
                separator,
            );
        }

        const contextMenuTexts: string[] | undefined = options["contextMenuTexts"];
        if (includesAny(widgetType, ["ScaledSlider", "Spinner"])) {
            result.push(this.widgetItem("Settings", widgetKey, "open-settings"), separator);
        } else if (contextMenuTexts !== undefined && includesAny(widgetType, widgetsWithMenuTexts)) {
            // Table: save data, copy data, ...
            result.push(...contextMenuTexts.map(text => this.widgetItem(text, widgetKey, text)), separator);
        } else if (widgetType.includes("Terminal")) {
            result.push(
                this.widgetItem("Copy", widgetKey, "copy-terminal-text"),
                this.widgetItem("Paste", widgetKey, "paste-terminal-text"),
                separator,
            );
        } else if (widgetType.includes("Help") || widgetsWithSelectableText.some(otherType => widgetType.startsWith(otherType))) {
            // non-input area of widgets, we want to copy the selected text
            if (options["textSelected"] === true && typeof options["selectedText"] === "string") {
                result.push({ label: "Copy", role: "copy", accelerator: "CmdOrCtrl+c" }, separator);
            }
        } else if (widgetType.includes("ChannelGraph") && options["showChannelGraphOptions"] === true) {
            result.push(
                this.widgetItem("Clear graph", widgetKey, "clear-graph"),
                this.widgetItem("Graph settings", widgetKey, "show-settings"),
                separator,
            );
        }
        return result;
    };
}
