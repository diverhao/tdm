import * as React from "react";
import type { DisplayWindowClient } from "./DisplayWindowClient";
import { g_widgets1, liquidGlassStyle, liquidGlassStyleDark } from "../../global/GlobalVariables";
import { copyText } from "../../global/copyText";
import ReactDOM from 'react-dom/client';
import { createPortal } from "react-dom";
import { isDarkMode } from "../../../common/GlobalMethods";
import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";

type type_contextMenuCommand = IpcMainProcToDispWin["context-menu-command"];

/** An entry has a label and either an action or a submenu. The other kind of item is the separator. */
type type_menuItem = {
    label?: string;
    click?: () => void;
    submenu?: type_menuItem[];
    type?: "separator";
};

const separator: type_menuItem = { type: "separator" };

/** They have no state, so there is nothing to save. */
const statelessUtilityWidgets = ["LogViewer", "CaSnooper", "Casw", "Calculator", "ProfilesViewer", "Help", "FileConverter", "Terminal"];
/** They have a state, so we should be able to save them. */
const statefulUtilityWidgets = ["PvMonitor", "TextEditor"];
/** Widgets that send their own menu entries */
const widgetsWithMenuTexts = ["LogViewer", "PvMonitor", "CaSnooper", "Casw", "FileConverter", "Table"];
const widgetsWithSelectableText = ["TdlViewer", "TextEditor", "ProfilesViewer", "LogViewer", "CaSnooper", "Casw", "Canvas", "SeqGraph"];

const includesAny = (widgetType: string, otherTypes: string[]) => otherTypes.some(otherType => widgetType.includes(otherType));

const getMenuTheme = () => {
    const inDarkMode = isDarkMode();
    return {
        separatorColor: inDarkMode ? "rgba(255, 255, 255, 0.15)" : "rgba(60, 60, 67, 0.16)",
        hoverBackgroundColor: inDarkMode ? "rgba(10, 132, 255, 0.96)" : "rgba(92, 161, 255, 1)",
        hoverColor: "rgba(255, 255, 255, 1)",
        fontSize: 13.5,
        fontWeight: 500,
        borderRadius: 10,
        menuPaddingX: 5,
        menuPaddingY: 5,
        itemPaddingX: 11,
        itemPaddingY: 3,
        itemMinHeight: 24,
        itemBorderRadius: 6,
        separatorInset: 24,
        separatorHeight: 12,
        submenuOffsetX: -3,
        submenuOffsetY: -8,
        submenuIndicatorWidth: 16,
        ...(inDarkMode ? liquidGlassStyleDark : liquidGlassStyle),
    };
};

/**
 * The class for invoking the context menu. It is on renderer process. <br>
 * 
 * In desktop mode, it sends the "show-context-menu" command to main process, calling the electron.js based 
 * context menu. This context menu is handled in class ContextMenuDesktop <br>
 * 
 * In web mode, it creates a div element in the renderer process. <br>
 * 
 */
export class ContextMenu {
    private readonly _displayWindowClient: DisplayWindowClient;
    private _widgetKeys: string[] = [];
    private _options: Record<string, any> = {};
    private _contextMenuCursorPosition: [number, number] = [0, 0];
    /** The menu on the page in web mode, `undefined` when it is closed */
    private _menu: { element: HTMLDivElement; root: ReactDOM.Root } | undefined = undefined;

    constructor(displayWindowClient: DisplayWindowClient) {
        this._displayWindowClient = displayWindowClient;
        // before the elements of the page and the prompt get the key
        window.addEventListener("keydown", this.closeOnEscape, true);
    }

    getDisplayWindowClient = () => {
        return this._displayWindowClient;
    };

    setContextMenuCursorPosition = (x: number, y: number) => {
        this._contextMenuCursorPosition = [x, y];
    };

    /** Where the menu was opened last time, relative to the window */
    getContextMenuCursorPosition = () => {
        return this._contextMenuCursorPosition;
    };

    // ------------------------- show and hide ------------------------

    /**
     * Show context menu after clicking the right button
     * 
     * In desktop mode, show the electron.js rendered context menu
     * 
     * In web mode, use a customized context menu
     */
    show = (widgetKey: string, [x, y]: [number, number], clickOptions: Record<string, any> = {}) => {
        const isSelection = widgetKey !== "Canvas" && g_widgets1.isEditing();
        const widgetKeys = isSelection ? g_widgets1.getSelectedWidgetKeys() : [widgetKey];
        // a file can give any key to a widget, its type decides on the entries
        const widgetType = g_widgets1.isEditing() ? undefined : g_widgets1.getBaseWidget(widgetKey)?.getType();
        const options = widgetType === undefined ? clickOptions : { ...clickOptions, widgetType };

        const displayWindowClient = this.getDisplayWindowClient();
        if (displayWindowClient.getMainProcessMode() === "desktop") {
            displayWindowClient.getIpcManager().sendFromRendererProcess("show-context-menu", {
                mode: g_widgets1.getRendererWindowStatusStr(),
                displayWindowId: displayWindowClient.getWindowId(),
                widgetKeys: widgetKeys,
                options: options,
            });
        } else {
            this._widgetKeys = widgetKeys;
            this._options = options;
            this.showElement([x, y]);
        }
    };

    private showElement = ([x, y]: [number, number]) => {
        this.hideElement();
        const element = document.createElement("div");
        element.id = "context-menu";
        document.body.appendChild(element);
        const root = ReactDOM.createRoot(element);
        root.render(<this._ElementContextMenu x={x} y={y}></this._ElementContextMenu>);
        this._menu = { element, root };
    };

    /**
     * Close the menu of web mode.
     *
     * This is carried out in mouse down event handler in Canvas and Widgets before any other actions.
     * It cannot be done in window, if so, the DisplayWindowClient.showContextMenu() may be invoked earlier than
     * hideElement(), which causes the context menu cannot be shown.
     */
    hideElement = () => {
        const menu = this._menu;
        if (menu === undefined) {
            return;
        }
        this._menu = undefined;
        menu.element.remove();
        // the click on a menu item comes from this root, it cannot be unmounted before the click is handled
        setTimeout(() => menu.root.unmount(), 0);
    };

    /** The Escape key only closes the menu, it does nothing else. */
    private closeOnEscape = (event: KeyboardEvent) => {
        if (this._menu !== undefined && event.key === "Escape") {
            event.preventDefault();
            event.stopImmediatePropagation();
            this.hideElement();
        }
    };

    // --------------------------- elements ---------------------------

    private _ElementContextMenu = ({ x, y }: { x: number; y: number }) => {
        const menuTheme = getMenuTheme();

        return (
            <>
                <div ref={element => this.keepInWindow(element, x, x, y)} style={{
                    position: "fixed",
                    left: x,
                    top: y,
                    maxHeight: "100%",
                    overflowY: "auto",
                    backgroundColor: menuTheme.backgroundColor,
                    color: menuTheme.color,
                    border: menuTheme.border,
                    outline: menuTheme.outline,
                    borderRadius: menuTheme.borderRadius,
                    backdropFilter: menuTheme.backdropFilter,
                    WebkitBackdropFilter: menuTheme.WebkitBackdropFilter,
                    boxShadow: menuTheme.boxShadow,
                    fontFamily: menuTheme.fontFamily,
                    fontSize: menuTheme.fontSize,
                    fontWeight: menuTheme.fontWeight,
                    paddingLeft: menuTheme.menuPaddingX,
                    paddingRight: menuTheme.menuPaddingX,
                    paddingTop: menuTheme.menuPaddingY,
                    paddingBottom: menuTheme.menuPaddingY,
                    display: "inline-flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    justifyContent: "flex-start",
                    userSelect: "none",
                    boxSizing: "border-box",
                    minWidth: 240,
                    WebkitFontSmoothing: "antialiased",
                }}>
                    {
                        this.getTemplate().map((menuItem, index) => {
                            return (
                                <this._ElementMenuItem key={index} menuItem={menuItem}></this._ElementMenuItem>
                            )
                        })
                    }
                </div>
                <div id="context-menu-submenu-root"></div>
            </>
        );
    }

    /**
     * Open a menu on the other side if there is no space on the right, and higher if there is not enough below.
     *
     * @param left where the menu begins if it is on the right side of the mouse or of its entry
     * @param otherRight where it ends on the other side
     */
    private keepInWindow = (element: HTMLDivElement | null, left: number, otherRight: number, top: number) => {
        if (element === null) {
            return;
        }
        const { offsetWidth, offsetHeight } = element;
        const { clientWidth, clientHeight } = document.documentElement;
        if (left + offsetWidth > clientWidth) {
            element.style["left"] = `${Math.max(0, otherRight - offsetWidth)}px`;
        }
        if (top + offsetHeight > clientHeight) {
            element.style["top"] = `${Math.max(0, clientHeight - offsetHeight)}px`;
        }
    }

    private _ElementSubMenu = ({ submenu, show, anchorRect, onMouseEnter, onMouseLeave }: {
        submenu: type_menuItem[];
        show: boolean;
        anchorRect: DOMRect | null;
        onMouseEnter: () => void;
        onMouseLeave: () => void;
    }) => {
        const menuTheme = getMenuTheme();
        const portalContainer = document.getElementById("context-menu-submenu-root");

        if (!show || anchorRect === null || portalContainer === null) {
            return null;
        }
        const left = anchorRect.right + menuTheme.submenuOffsetX;
        const top = anchorRect.top + menuTheme.submenuOffsetY;

        return createPortal((
            <div ref={element => this.keepInWindow(element, left, anchorRect.left - menuTheme.submenuOffsetX, top)} style={{
                position: "fixed",
                width: "auto",
                height: "auto",
                maxHeight: "100%",
                overflowY: "auto",
                top: top,
                left: left,
                backgroundColor: menuTheme.backgroundColor,
                backdropFilter: menuTheme.backdropFilter,
                WebkitBackdropFilter: menuTheme.WebkitBackdropFilter,
                borderRadius: menuTheme.borderRadius,
                color: menuTheme.color,
                fontFamily: menuTheme.fontFamily,
                fontSize: menuTheme.fontSize,
                fontWeight: menuTheme.fontWeight,
                paddingLeft: menuTheme.menuPaddingX,
                paddingRight: menuTheme.menuPaddingX,
                paddingTop: menuTheme.menuPaddingY,
                paddingBottom: menuTheme.menuPaddingY,
                display: "inline-flex",
                flexDirection: "column",
                alignItems: "flex-start",
                justifyContent: "flex-start",
                border: menuTheme.border,
                outline: menuTheme.outline,
                boxShadow: menuTheme.boxShadow,
                userSelect: "none",
                boxSizing: "border-box",
                minWidth: 220,
                WebkitFontSmoothing: "antialiased",
                zIndex: 1,
            }}
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
            >
                {
                    submenu.map((menuItem, index) => {
                        return (
                            <this._ElementMenuItem key={index} menuItem={menuItem}></this._ElementMenuItem>
                        )
                    })
                }
            </div>
        ), portalContainer);
    }

    private _ElementMenuItem = ({ menuItem }: { menuItem: type_menuItem }) => {
        const menuTheme = getMenuTheme();
        const refElement = React.useRef<HTMLDivElement>(null);
        const [showSubMenu, setShowSubMenu] = React.useState(false);
        const [submenuAnchorRect, setSubmenuAnchorRect] = React.useState<DOMRect | null>(null);
        const closeSubMenuTimerRef = React.useRef<number | null>(null);

        const { label, click, submenu, type } = menuItem;

        React.useEffect(() => {
            return () => {
                if (closeSubMenuTimerRef.current !== null) {
                    window.clearTimeout(closeSubMenuTimerRef.current);
                }
            };
        }, []);

        const clearCloseSubMenuTimer = () => {
            if (closeSubMenuTimerRef.current !== null) {
                window.clearTimeout(closeSubMenuTimerRef.current);
                closeSubMenuTimerRef.current = null;
            }
        };

        const setHoverStyle = () => {
            if (refElement.current !== null) {
                refElement.current.style["backgroundColor"] = menuTheme.hoverBackgroundColor;
                refElement.current.style["color"] = menuTheme.hoverColor;
            }
        };

        const clearHoverStyle = () => {
            if (refElement.current !== null) {
                refElement.current.style["backgroundColor"] = "rgba(60, 135, 210, 0)";
                refElement.current.style["color"] = menuTheme.color;
            }
        };

        const openSubMenu = () => {
            clearCloseSubMenuTimer();
            setHoverStyle();
            if (refElement.current !== null) {
                setSubmenuAnchorRect(refElement.current.getBoundingClientRect());
            }
            setShowSubMenu(true);
        };

        const closeSubMenu = () => {
            clearCloseSubMenuTimer();
            clearHoverStyle();
            setShowSubMenu(false);
        };

        const scheduleCloseSubMenu = () => {
            clearCloseSubMenuTimer();
            closeSubMenuTimerRef.current = window.setTimeout(() => {
                closeSubMenu();
            }, 120);
        };

        if (label !== undefined) {
            return (
                <div
                    ref={refElement}
                    style={{
                        paddingTop: menuTheme.itemPaddingY,
                        paddingBottom: menuTheme.itemPaddingY,
                        paddingLeft: menuTheme.itemPaddingX,
                        paddingRight: menuTheme.itemPaddingX,
                        borderRadius: menuTheme.itemBorderRadius,
                        boxSizing: "border-box",
                        width: "100%",
                        cursor: "default",
                        position: "relative",
                        whiteSpace: "nowrap",
                        display: "inline-flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        userSelect: "none",
                        color: menuTheme.color,
                        minHeight: menuTheme.itemMinHeight,
                    }}
                    onMouseEnter={() => {
                        if (submenu !== undefined) {
                            openSubMenu();
                        } else {
                            setHoverStyle();
                        }
                    }}
                    onMouseLeave={() => {
                        if (submenu !== undefined) {
                            scheduleCloseSubMenu();
                        } else {
                            clearHoverStyle();
                        }
                    }}
                    onClick={(event: React.MouseEvent) => {
                        event.stopPropagation();
                        event.preventDefault();
                        if (click !== undefined) {
                            // first, so that the menu does not stay on the page if the action fails, or in a picture of it
                            this.hideElement();
                            click();
                        }
                    }}
                    onMouseDown={(event: React.MouseEvent) => {
                        event.preventDefault();
                    }}
                >
                    {submenu !== undefined ?
                        <>
                            <div style={{
                                flex: 1,
                                paddingRight: 14,
                            }}>
                                {label}
                            </div>
                            <div style={{
                                width: menuTheme.submenuIndicatorWidth,
                                display: "inline-flex",
                                justifyContent: "center",
                                alignItems: "center",
                                flexShrink: 0,
                            }}>
                                <div style={{
                                    width: 7,
                                    height: 7,
                                    borderTop: "1.75px solid currentColor",
                                    borderRight: "1.75px solid currentColor",
                                    transform: "rotate(45deg)",
                                    boxSizing: "border-box",
                                }}>
                                </div>
                            </div>
                        </>
                        :
                        label}
                    {submenu !== undefined ?
                        <this._ElementSubMenu
                            submenu={submenu}
                            show={showSubMenu}
                            anchorRect={submenuAnchorRect}
                            onMouseEnter={() => {
                                clearCloseSubMenuTimer();
                                setHoverStyle();
                            }}
                            onMouseLeave={() => {
                                scheduleCloseSubMenu();
                            }}
                        ></this._ElementSubMenu>
                        : null}
                </div>
            )
        } else if (type === "separator") {
            return (
                <div style={{
                    width: "100%",
                    height: menuTheme.separatorHeight,
                    display: "flex",
                    justifyContent: 'center',
                    alignItems: "center",
                    userSelect: "none",
                    paddingLeft: menuTheme.separatorInset,
                    paddingRight: menuTheme.separatorInset,
                    boxSizing: "border-box",
                }}>
                    <hr style={{
                        width: "100%",
                        margin: 0,
                        border: "none",
                        borderTop: `0.5px solid ${menuTheme.separatorColor}`
                    }}></hr>
                </div>
            )
        } else {
            return null;
        }
    }

    // --------------------------- contents ---------------------------

    /** Create the menu for the present click. */
    private getTemplate = (): type_menuItem[] => {
        const isCanvas = this._widgetKeys[0] === "Canvas";
        if (g_widgets1.isEditing()) {
            return isCanvas ? this.createEditingCanvasMenu() : this.createEditingWidgetMenu();
        }

        const widgetKey = this._widgetKeys[0];
        const widgetType: string = this._options["widgetType"] ?? widgetKey;
        const hiddenLabels = this.getHiddenLabels(widgetType);
        return [
            ...this.createWidgetSpecificItems(widgetKey, widgetType, this._options),
            ...this.createOperatingMenu(isCanvas ? undefined : this._widgetKeys)
                .filter(({ label }) => label === undefined || !hiddenLabels.includes(label)),
        ];
    };

    /** The entries of the operating menu that make no sense for this window or widget. */
    private getHiddenLabels = (widgetType: string): string[] => {
        const result: string[] = [];
        if (!g_widgets1.getRoot().getEditable() || this.getDisplayWindowClient().getIsUtilityWindow()) {
            result.push("Edit Display");
        }
        if (includesAny(widgetType, statelessUtilityWidgets)) {
            result.push("Reload Display", "Save Display (to Server) As", "Download Display (to Local)", "Duplicate Display", "Copy PV Names", "Copy PV Values");
        } else if (includesAny(widgetType, statefulUtilityWidgets)) {
            result.push("Reload Display", "Duplicate Display", "Copy PV Names", "Copy PV Values");
        }
        return result;
    };

    /** An entry that does the same as in desktop mode */
    private commandItem = (label: string, command: type_contextMenuCommand): type_menuItem => {
        return { label, click: () => this.getDisplayWindowClient().getIpcManager().handleContextMenuCommand(command) };
    };

    /** An entry that is handled by one widget */
    private widgetItem = (label: string, widgetKey: string, actionName: string): type_menuItem => {
        return { label, click: () => this.getDisplayWindowClient().getIpcManager().handleWidgetSpecificAction({ widgetKey, actionName }) };
    };

    // ------------------------ shared entries ------------------------

    private createOpenItems = (browseLabel: string): type_menuItem[] => {
        const displayWindowClient = this.getDisplayWindowClient();
        return [
            { label: "Open Display (on Server)", click: () => displayWindowClient.getDisplayWindowFile().openServerTdlFileInWebMode() },
            { label: "Open Display (on Local)", click: () => displayWindowClient.getDisplayWindowFile().openLocalTdlFileInWebMode() },
            this.commandItem(browseLabel, { command: "file-browser", subcommand: ["", false] }),
            {
                label: "Create New Display",
                click: () => displayWindowClient.getIpcManager().sendFromRendererProcess("create-blank-display-window", {
                    windowId: displayWindowClient.getWindowId(),
                }),
            },
        ];
    };

    private createWindowItems = (): type_menuItem[] => {
        const displayWindowClient = this.getDisplayWindowClient();
        return [
            this.commandItem("Toggle Title", { command: "toggle-title" }),
            separator,
            {
                label: "Take Screenshot",
                submenu: [
                    { label: "Save to Image File", click: () => displayWindowClient.getDisplayWindowFile().downloadScreenshot() },
                    { label: "Copy to Clipboard as Image", click: () => displayWindowClient.takeScreenshot() },
                ],
            },
            { label: "Print", click: () => displayWindowClient.print() },
            this.commandItem("Help", { command: "help" }),
        ];
    };

    /** Browsers do not let a page paste, cut or undo, so there is only a copy entry. */
    private createCopyItems = (text: string): type_menuItem[] => {
        return [{ label: "Copy", click: () => copyText(text) }, separator];
    };

    // ------------------------- editing mode -------------------------

    private createEditingCanvasMenu = (): type_menuItem[] => {
        const createWidgetMenu = (label: string, entries: ([string, string] | undefined)[]): type_menuItem => ({
            label: label,
            submenu: entries.map(entry => entry === undefined
                ? separator : this.commandItem(entry[0], { command: "create-widget", subcommand: entry[1] })),
        });

        return [
            this.commandItem("Execute Display", { command: "execute-display" }),
            this.commandItem("Save Display (to Server)", { command: "save-display" }),
            this.commandItem("Save Display (to Server) As", { command: "save-display-as" }),
            this.commandItem("Download Display (to Local)", { command: "download-display" }),
            this.commandItem("Duplicate Display", { command: "duplicate-display" }),
            this.commandItem("Reload Display", { command: "reload-display" }),
            this.commandItem("Show Display Contents", { command: "show-tdl-file-contents" }),
            separator,
            ...this.createOpenItems("Browse Display on Server"),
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
                ["XY Plot", "xy-plot"],
                ["PV Table", "pv-table"],
                ["Calculator", "calculator"],
                ["Channel Graph", "channel-graph"],
            ]),
            separator,
            this.commandItem("Undo", { command: "undo" }),
            this.commandItem("Redo", { command: "redo" }),
            this.commandItem("Paste Widgets", { command: "paste-widgets" }),
            this.commandItem("Select All Widgets", { command: "select-all-widgets" }),
            separator,
            ...this.createWindowItems(),
        ];
    };

    private createEditingWidgetMenu = (): type_menuItem[] => {
        const createArrangeMenu = (label: string, command: string, entries: [string, string][]): type_menuItem => ({
            label: label,
            submenu: entries.map(([entryLabel, subcommand]) => this.commandItem(entryLabel, { command, subcommand })),
        });

        return [
            this.commandItem("Copy Widgets", { command: "copy-widgets" }),
            this.commandItem("Cut Widgets", { command: "cut-widgets" }),
            this.commandItem("Paste Widgets", { command: "paste-widgets" }),
            this.commandItem("Delete Widgets", { command: "delete-widgets" }),
            this.commandItem("Duplicate Widgets", { command: "duplicate-widgets" }),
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
            this.commandItem("Help", { command: "help" }),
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
            this.commandItem("Edit Display", { command: "edit-display" }),
            this.commandItem("Save Display (to Server) As", { command: "save-display-as" }),
            this.commandItem("Download Display (to Local)", { command: "download-display" }),
            this.commandItem("Duplicate Display", { command: "duplicate-display" }),
            this.commandItem("Reload Display", { command: "reload-display" }),
            this.commandItem("Show Display Contents", { command: "show-tdl-file-contents" }),
            separator,
            ...this.createOpenItems("Browse Displays on Server"),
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
            ...(widgetKeys === undefined ? [this.commandItem("Channel Graph", { command: "channel-graph" })] : []),
            separator,
            ...this.createWindowItems(),
        ];
    };

    private createWidgetSpecificItems = (widgetKey: string, widgetType: string, options: Record<string, any>): type_menuItem[] => {
        const result: type_menuItem[] = [];

        // <input /> or <textarea /> element, show copy if there is text selected
        if (options["inputElementFocused"] === true) {
            const selectedText = window.getSelection()?.toString() ?? "";
            if (selectedText !== "") {
                result.push(...this.createCopyItems(selectedText));
            }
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
                result.push(...this.createCopyItems(options["selectedText"]));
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
