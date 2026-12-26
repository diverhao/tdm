import * as path from "path";

/** Full path of the icon of the TDM windows. */
export const getWindowIcon = (): string => {
    const iconFile =
        process.platform === "linux"
            ? "icon-linux.png"
            : process.platform === "win32"
                ? "icon-windows.png"
                : "icon-macos.png";
    return path.join(__dirname, `../../common/resources/webpages/${iconFile}`);
};

/**
 * The settings for the pages of the main window and the display windows.
 *
 * @param preload full path of the preload script
 */
export const getWebPreferences = (preload: string): Electron.WebPreferences => ({
    preload: preload,
    // the pages talk to the main process through a WebSocket and never use node: a page without it starts faster
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webviewTag: true,
    backgroundThrottling: false,
    webSecurity: false,
    defaultFontFamily: {
        standard: "Arial",
    },
});
