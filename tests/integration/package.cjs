// Package just the host architecture. Keep release output, credentials and
// publishing out of the regression run, even on a developer's workstation.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { existsSync, mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { archFromString, build, DIR_TARGET, Platform } = require("electron-builder");
const addVulkanLoader = require("../../scripts/add-vulkan-loader.cjs");

/** Both files are needed to draw the plots without a graphics card. */
function checkSoftwareGraphics(resources) {
    const folder = join(resources, "../Frameworks/Electron Framework.framework/Libraries");
    for (const name of ["libvk_swiftshader.dylib", "libvulkan.dylib"]) assert.ok(existsSync(join(folder, name)), name);
}

async function checkPackage() {
    const output = mkdtempSync(join(tmpdir(), "tdm-package-"));
    try {
        let archive;
        await build({
            publish: "never",
            targets: Platform.current().createTarget(DIR_TARGET, archFromString(process.arch)),
            config: {
                directories: { output },
                mac: { identity: null },
                win: { signAndEditExecutable: false },
                afterPack(context) {
                    const { appOutDir, packager } = context;
                    addVulkanLoader(context);
                    archive = join(packager.getResourcesDir(appOutDir), "app.asar");
                    if (process.platform === "darwin") checkSoftwareGraphics(packager.getResourcesDir(appOutDir));
                },
            },
        });
        assert.ok(archive && existsSync(archive), "missing application archive");
        for (const name of ["WsPvClient.js", "WsPvClient.py"]) {
            assert.ok(existsSync(join(archive + ".unpacked", "dist/mainProcess/mainProcess", name)), name);
        }
        // A user's script loads the client with a plain node, so it can use only unpacked files. The temporary
        // folder has no node_modules of a parent folder that could hide a missing one.
        execFileSync(process.execPath, ["-e", "require(process.argv[1])", join(archive + ".unpacked", "dist/mainProcess/mainProcess/WsPvClient.js")]);
        // the hidden Electron tests, with the program from the archive
        execFileSync(process.execPath, [join(__dirname, "../../scripts/run-integration.cjs")], {
            env: { ...process.env, TDM_TEST_ASAR: archive },
            stdio: "inherit",
        });
    } finally {
        rmSync(output, { recursive: true, force: true });
    }
}

checkPackage().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
