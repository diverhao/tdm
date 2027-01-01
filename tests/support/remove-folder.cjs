const { rmSync } = require("node:fs");

/**
 * Remove a temporary folder at the end of a test.
 *
 * Windows refuses this while a file in it is open, for example in the test itself or in the virus scanner. That is no
 * fault of TDM, so the folder stays there.
 */
function removeFolder(folder) {
    try {
        rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch (error) {
        if (process.platform !== "win32") throw error;
    }
}

module.exports = { removeFolder };
