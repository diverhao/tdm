const { setTimeout: delay } = require("node:timers/promises");

/**
 * Wait until a page has drawn its next frame.
 *
 * New values need some milliseconds to the page, and the page needs some to move its contents. Without a limit for the
 * frames, see run-integration.cjs, the next one comes earlier. So this takes at least as long as on a usual screen.
 */
async function nextFrame(webContents) {
    await Promise.all([webContents.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)))"), delay(16)]);
}

module.exports = { nextFrame };
