import { BrowserWindow } from "electron";
import { setTimeout as delay } from "timers/promises";

const maxAttempts = 3;
const retryDelayMs = 100;

/**
 * Take a picture of the page in a window.
 *
 * For a moment after a page is drawn for the first time the browser may have no picture of it. Electron reports this as
 * an error, so ask again.
 */
export async function capturePage(browserWindow: BrowserWindow): Promise<Electron.NativeImage> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await browserWindow.webContents.capturePage();
        } catch (e) {
            if (attempt === maxAttempts || browserWindow.isDestroyed()) {
                throw e;
            }
            await delay(retryDelayMs);
        }
    }
}
