const { setTimeout: delay } = require("node:timers/promises");

/**
 * Take a picture of a page. Electron reports an error while there is none yet, for example just after the page was opened.
 *
 * @param rect the part of the page, by default all of it
 */
async function capture(webContents, rect) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await (rect === undefined ? webContents.capturePage() : webContents.capturePage(rect));
        } catch (error) {
            if (attempt === 10) throw error;
            await delay(50);
        }
    }
}

module.exports = { capture };
