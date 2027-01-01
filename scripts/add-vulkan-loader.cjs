// electron-builder runs this for each package, before it is signed.
//
// Without a usable graphics card, or after the graphics process has crashed several times, the browser draws the plots with
// SwiftShader. Electron 45 for macOS has this library, but not libvulkan.dylib, which the browser opens first: the plots
// would stay blank. SwiftShader can also be opened directly, so a link with this name is enough.
const { lstatSync, symlinkSync } = require("node:fs");
const { join } = require("node:path");

module.exports = function addVulkanLoader({ electronPlatformName, appOutDir, packager }) {
    if (electronPlatformName !== "darwin") return;
    const folder = join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries");
    const loader = join(folder, "libvulkan.dylib");
    // a later version of Electron may bring it
    if (lstatSync(loader, { throwIfNoEntry: false }) === undefined) symlinkSync("libvk_swiftshader.dylib", loader);
};
