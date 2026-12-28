import type { DisplayWindowClient } from "../windows/DisplayWindow/DisplayWindowClient";
import { g_widgets1 } from "../global/GlobalVariables";
import { BaseWidget } from "../widgets/BaseWidget/BaseWidget";
import { SidebarLargeInput } from "../widgets/BaseWidget/SidebarLargeInput";
import { rendererWindowState } from "../windows/DisplayWindow/WindowState";
import { Log } from "../../common/Log";

/** Ctrl and one of these letters is a command of the browser itself on Linux and Windows, for example save, print or reload. */
const lettersOfBrowser = "degnoprstuy";

/**
 * The keyboard shortcuts of a display window.
 *
 * They work while no input element has the focus. Shortcuts that change the display work only in editing mode, and not behind a dialog. <br>
 *
 * Meta is the Cmd key on macOS. On Linux and Windows the Ctrl key does the same, as the menus show it. <br>
 *
 * Meta + c, copy widgets <br>
 * Meta + x, cut widgets <br>
 * Meta + v, paste widgets <br>
 * Meta + d, duplicate widgets in editing mode, duplicate display in operating mode <br>
 * Meta + g, group widgets <br>
 * Meta + u, ungroup widgets <br>
 * Meta + z, undo <br>
 * Meta + y, redo <br>
 * Meta + a, select all widgets <br>
 * Meta + s, save tdl in editing mode and in utility windows <br>
 * Meta + Shift + s, save tdl as <br>
 * Meta + o, open tdl file <br>
 * Meta + n, create new blank display <br>
 * Meta + p, print <br>
 * Meta + e, edit or execute display <br>
 * Meta + r, reload display <br>
 * Meta + t, toggle title <br>
 * Arrow, move the widgets by 1 pixel <br>
 * Meta + Arrow, move the right or bottom edge by 1 pixel <br>
 * Shift + Arrow, move the left or top edge by 1 pixel <br>
 * Delete or Backspace, delete the selected widgets <br>
 * Escape, deselect the widgets <br>
 * F1, help <br>
 * F2, bring up main window <br>
 * F6, F7 and F8, take a screenshot to the clipboard, a file or the image folder
 */
export class Keyboard {
    private readonly _displayWindowClient: DisplayWindowClient;

    private _metaDown: boolean = false;
    private _shiftDown: boolean = false;
    private _ctrlDown: boolean = false;
    private _altDown: boolean = false;

    constructor(displayWindowClient: DisplayWindowClient) {
        this._displayWindowClient = displayWindowClient;
    }

    getDisplayWindowClient = () => {
        return this._displayWindowClient;
    };

    startToListen = () => {
        window.addEventListener("keydown", this.handleKeyDown);
        window.addEventListener("keyup", this.handleKeyUp);
    };

    private handleKeyDown = (event: KeyboardEvent) => {
        Log.debug("keydown", event.key);
        this.updateModifierKeys(event);
        if (!this.useShortcuts() || this.isBehindDialog()) {
            return;
        }

        switch (this.getKey(event)) {
            case "Escape":
                this.on_Escape_down();
                break;
            case "ArrowRight":
                this.on_Arrow_down(event, 1, 0);
                break;
            case "ArrowLeft":
                this.on_Arrow_down(event, -1, 0);
                break;
            case "ArrowUp":
                this.on_Arrow_down(event, 0, -1);
                break;
            case "ArrowDown":
                this.on_Arrow_down(event, 0, 1);
                break;
            case "Backspace":
            case "Delete":
                this.on_Delete_down();
                break;
            case "a":
                this.on_a_down(event);
                break;
            case "c":
                this.on_c_down();
                break;
            case "d":
                this.on_d_down(event);
                break;
            case "e":
                this.on_e_down(event);
                break;
            case "g":
                this.on_g_down(event);
                break;
            case "n":
                this.on_n_down();
                break;
            case "o":
                this.on_o_down(event);
                break;
            case "p":
                this.on_p_down(event);
                break;
            case "r":
                this.on_r_down(event);
                break;
            case "s":
                this.on_s_down(event);
                break;
            case "t":
                this.on_t_down();
                break;
            case "u":
                this.on_u_down(event);
                break;
            case "v":
                this.on_v_down();
                break;
            case "x":
                this.on_x_down();
                break;
            case "y":
                this.on_y_down(event);
                break;
            case "z":
                this.on_z_down(event);
                break;
            case "F1":
            case "F6":
            case "F7":
                // The shortcut follows with the keyup event, but a browser would already show its own help or move the focus.
                if (this.noModifierKeyDown()) {
                    this.preventBrowserAction(event);
                }
                break;
            default:
                break;
        }
    };

    private handleKeyUp = (event: KeyboardEvent) => {
        Log.debug("keyup", event.key);
        this.updateModifierKeys(event);
        if (!this.useShortcuts()) {
            return;
        }

        // keypress event is deprecated, we use keyup to emulate it
        switch (event.key) {
            case "F1":
                this.on_F1_press();
                break;
            case "F2":
                this.on_F2_press();
                break;
            case "F6":
                this.takeScreenshot("clipboard");
                break;
            case "F7":
                this.takeScreenshot("file");
                break;
            case "F8":
                this.takeScreenshot("folder");
                break;
            default:
                break;
        }
    };

    // ---------------- on_key_down ------------------

    private on_Escape_down = () => {
        if (g_widgets1.isEditing()) {
            // otherwise the release of the mouse button would select the widgets again
            g_widgets1.getMouseSelectionRegionWidget()?.finish();
            g_widgets1.deselectAllWidgets(true);
        }
    };

    /**
     * Without a modifier key all selected widgets move by (dx, dy). One selected widget can also be resized:
     * Meta moves its right and bottom edges, Shift its left and top edges.
     */
    private on_Arrow_down = (event: KeyboardEvent, dx: number, dy: number) => {
        const widgetKeys = g_widgets1.isEditing() ? g_widgets1.getSelectedWidgetKeys() : [];
        if (widgetKeys.length === 0) {
            return;
        }
        // the page must not scroll while the widgets move
        event.preventDefault();

        let changed = false;
        if (this.noModifierKeyDown()) {
            g_widgets1.getWidgetEditor().moveWidgetsInXY(widgetKeys, dx, dy, true);
            changed = true;
        } else if (this.onlyMetaDown() && widgetKeys.length === 1) {
            changed = this.resizeWidget(widgetKeys[0], 0, 0, dx, dy);
        } else if (this.onlyShiftDown() && widgetKeys.length === 1) {
            changed = this.resizeWidget(widgetKeys[0], dx, dy, -dx, -dy);
        }
        if (changed) {
            this.getDisplayWindowClient().getActionHistory().registerAction();
        }
    };

    /** @returns false if there is no such widget, or if it would shrink to less than 1 pixel */
    private resizeWidget = (widgetKey: string, dLeft: number, dTop: number, dWidth: number, dHeight: number): boolean => {
        const widget = g_widgets1.getWidget2(widgetKey);
        if (!(widget instanceof BaseWidget)) {
            return false;
        }
        const { left, top, width, height } = widget.getStyle();
        if ((dWidth < 0 && width + dWidth < 1) || (dHeight < 0 && height + dHeight < 1)) {
            return false;
        }
        widget.resize(left + dLeft, top + dTop, width + dWidth, height + dHeight, false);
        g_widgets1.updateSidebar(true);
        return true;
    };

    private on_Delete_down = () => {
        if (this.noModifierKeyDown() && g_widgets1.isEditing()) {
            g_widgets1.getWidgetCreator().removeSelectedWidgets(true);
        }
    };

    private on_a_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown() && g_widgets1.isEditing()) {
            this.preventTextCommand(event);
            g_widgets1.getWidgetEditor().selectAllWidgets(true);
        }
    };

    private on_c_down = () => {
        if (this.onlyMetaDown()) {
            g_widgets1.getWidgetCreator().copySelectedWidgets();
        }
    };

    private on_d_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown()) {
            this.preventBrowserAction(event);
            if (g_widgets1.isEditing()) {
                g_widgets1.getWidgetCreator().duplicateSelectedWidgets();
            } else {
                g_widgets1.getWidgetCreator().duplicateDisplay();
            }
        }
    };

    private on_e_down = (event: KeyboardEvent) => {
        if (!this.onlyMetaDown()) {
            return;
        }
        this.preventBrowserAction(event);
        const root = g_widgets1.getRoot();
        if (g_widgets1.isEditing()) {
            root.getWindowModeController().setMode(rendererWindowState.operating, true, true).catch(Log.error);
        } else if (root.getEditable() && !this.getDisplayWindowClient().getIsUtilityWindow()) {
            // a utility window can be editable, this only means that its settings can be saved
            root.getWindowModeController().setMode(rendererWindowState.editing, true, true).catch(Log.error);
        }
    };

    private on_g_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown() && g_widgets1.isEditing()) {
            this.preventBrowserAction(event);
            g_widgets1.getWidgetCreator().groupSelectedWidgets();
        }
    };

    private on_n_down = () => {
        if (this.onlyMetaDown()) {
            this.getDisplayWindowClient().getIpcManager().sendFromRendererProcess("create-blank-display-window", {
                windowId: this.getDisplayWindowClient().getWindowId(),
            });
        }
    };

    private on_o_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown()) {
            this.preventBrowserAction(event);
            this.getDisplayWindowClient().getDisplayWindowFile().manualOpenTdl(g_widgets1.getRendererWindowStatus());
        }
    };

    private on_p_down = (event: KeyboardEvent) => {
        if (!this.onlyMetaDown()) {
            return;
        }
        this.preventBrowserAction(event);
        if (this.isInBrowser()) {
            this.getDisplayWindowClient().print();
        } else {
            this.getDisplayWindowClient().getIpcManager().sendFromRendererProcess("print-display-window", {
                displayWindowId: this.getDisplayWindowClient().getWindowId(),
            });
        }
    };

    private on_r_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown()) {
            this.preventBrowserAction(event);
            g_widgets1.getWidgetCreator().reloadTdlFile();
        }
    };

    private on_s_down = (event: KeyboardEvent) => {
        const displayWindowClient = this.getDisplayWindowClient();
        if (this.onlyMetaDown()) {
            this.preventBrowserAction(event);
            // the settings of a utility window are saved while it operates
            if (g_widgets1.isEditing() || displayWindowClient.getIsUtilityWindow()) {
                displayWindowClient.getDisplayWindowFile().saveTdl(displayWindowClient.getTdlFileName()).catch(Log.error);
            }
        } else if (this._metaDown && this._shiftDown && !this._ctrlDown && !this._altDown) {
            this.preventBrowserAction(event);
            displayWindowClient.getDisplayWindowFile().saveTdl("").catch(Log.error);
        }
    };

    private on_t_down = () => {
        if (this.onlyMetaDown()) {
            this.getDisplayWindowClient().toggleWindowTitle();
        }
    };

    private on_u_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown() && g_widgets1.isEditing()) {
            this.preventBrowserAction(event);
            g_widgets1.getWidgetCreator().ungroupSelectedWidgets();
        }
    };

    private on_v_down = () => {
        if (this.onlyMetaDown() && g_widgets1.isEditing()) {
            g_widgets1.getWidgetCreator().pasteSelectedWidgets(false);
        }
    };

    private on_x_down = () => {
        if (this.onlyMetaDown() && g_widgets1.isEditing()) {
            g_widgets1.getWidgetCreator().cutSelectedWidgets(true);
        }
    };

    private on_y_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown()) {
            this.preventBrowserAction(event);
            this.preventTextCommand(event);
            this.getDisplayWindowClient().getDisplayWindowFile().redo();
        }
    };

    private on_z_down = (event: KeyboardEvent) => {
        if (this.onlyMetaDown()) {
            this.preventTextCommand(event);
            this.getDisplayWindowClient().getDisplayWindowFile().undo();
        }
    };

    // -------------------- F1 ... F12 press ----------------------

    /**
     * Help
     */
    private on_F1_press = () => {
        if (this.noModifierKeyDown()) {
            g_widgets1.getUtilityWindows().openHelpWindow();
        }
    };

    /**
     * Bring up main window
     */
    private on_F2_press = () => {
        if (this.noModifierKeyDown()) {
            this.getDisplayWindowClient().getIpcManager().sendFromRendererProcess("bring-up-main-window", {});
        }
    };

    private takeScreenshot = (destination: "clipboard" | "file" | "folder") => {
        if (!this.noModifierKeyDown()) {
            return;
        }
        const displayWindowClient = this.getDisplayWindowClient();
        if (!this.isInBrowser()) {
            displayWindowClient.getIpcManager().sendFromRendererProcess("take-screenshot", {
                displayWindowId: displayWindowClient.getWindowId(),
                destination: destination,
            });
        } else if (destination === "clipboard") {
            // the main process cannot take a picture of a page in a browser, the page does it itself
            displayWindowClient.takeScreenshot();
        } else if (destination === "file") {
            displayWindowClient.getDisplayWindowFile().downloadScreenshot();
        }
    };

    // ------------------- modifier key status ------------------

    /**
     * Read the modifier keys from each event. Their own keyup event is lost when
     * the window or the page loses the focus while the key is down.
     */
    private updateModifierKeys = (event: KeyboardEvent) => {
        const isCtrlMeta = this.isCtrlMeta(event);
        this._metaDown = event.metaKey || isCtrlMeta;
        this._shiftDown = event.shiftKey;
        this._ctrlDown = event.ctrlKey && !isCtrlMeta;
        this._altDown = event.altKey;
    };

    /** Whether the Ctrl key stands for the Meta key in this event. */
    private isCtrlMeta = (event: KeyboardEvent): boolean => {
        if (!event.ctrlKey || event.metaKey || this.getDisplayWindowClient().getOsType() === "darwin") {
            return false;
        }
        return !this.isInBrowser() || !lettersOfBrowser.includes(this.getKey(event));
    };

    /** The letters are in upper case with Shift or Caps Lock. The events of a browser that fills in a form have no key. */
    private getKey = (event: KeyboardEvent): string => {
        return event.key?.length === 1 ? event.key.toLowerCase() : event.key;
    };

    private onlyMetaDown = () => {
        return this._metaDown && !this._shiftDown && !this._ctrlDown && !this._altDown;
    };

    private onlyShiftDown = () => {
        return !this._metaDown && this._shiftDown && !this._ctrlDown && !this._altDown;
    };

    private noModifierKeyDown = () => {
        return !this._metaDown && !this._shiftDown && !this._ctrlDown && !this._altDown;
    };

    // ----------------------- helpers --------------------------

    /**
     * Use the shortcuts when the display is loaded and the <body> ... </body> is active, otherwise use the default behavior
     */
    private useShortcuts = (): boolean => {
        return g_widgets1 !== undefined && document.activeElement?.tagName === "BODY";
    };

    /** A dialog covers the display that is edited: the user would not see what is changed, moved or deleted. */
    private isBehindDialog = (): boolean => {
        const displayWindowClient = this.getDisplayWindowClient();
        return g_widgets1.isEditing()
            && (displayWindowClient.getPrompt().isOpen() || displayWindowClient.getSymbolGallery().isOpen() || SidebarLargeInput.isOpen());
    };

    private isInBrowser = (): boolean => {
        return this.getDisplayWindowClient().getMainProcessMode() === "web";
    };

    /**
     * A browser would also save, print or reload the page, or add a bookmark. In desktop mode
     * the key must still reach the application menu.
     */
    private preventBrowserAction = (event: KeyboardEvent) => {
        if (this.isInBrowser()) {
            event.preventDefault();
        }
    };

    /**
     * On Linux and Windows the page itself selects all its text upon Ctrl + A, and Ctrl + Z and Ctrl + Y change
     * the text that was typed last in any input field.
     */
    private preventTextCommand = (event: KeyboardEvent) => {
        if (this.isCtrlMeta(event) && !this.isInBrowser() && g_widgets1.isEditing()) {
            event.preventDefault();
        }
    };
}
