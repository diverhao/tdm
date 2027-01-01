import { BrowserWindow, Menu, MenuItem } from "electron";

/**
 * Create a window for a web page, the caller loads the page. The window has no buttons, so the
 * navigation is in the context menu.
 */
export const createWebPageWindow = (): BrowserWindow => {
    const window = new BrowserWindow({
        width: 1200,
        height: 1100,
        backgroundColor: `rgb(255, 255, 255)`,
        title: "TDM Display Window",
        resizable: true,
        frame: true,
        autoHideMenuBar: true,
        minWidth: 200,
        minHeight: 100,
        show: true,
        webPreferences: {},
    });

    const menu = new Menu();
    const addItem = (label: string, click: () => void) => menu.append(new MenuItem({ label, click }));
    const { navigationHistory } = window.webContents;
    addItem("Back", () => {
        if (navigationHistory.canGoBack()) {
            navigationHistory.goBack();
        }
    });
    addItem("Forward", () => {
        if (navigationHistory.canGoForward()) {
            navigationHistory.goForward();
        }
    });
    addItem("Reload", () => window.webContents.reloadIgnoringCache());
    addItem("Copy", () => window.webContents.copy());
    addItem("Paste", () => window.webContents.paste());

    window.webContents.on("context-menu", (event) => {
        event.preventDefault();
        menu.popup();
    });
    return window;
};
