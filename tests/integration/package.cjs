// Package just the host architecture. Keep release output, credentials and
// publishing out of the regression run, even on a developer's workstation.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { existsSync, mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { archFromString, build, DIR_TARGET, Platform } = require("electron-builder");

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
                afterPack({ appOutDir, packager }) {
                    archive = join(packager.getResourcesDir(appOutDir), "app.asar");
                },
            },
        });
        assert.ok(archive && existsSync(archive), "missing application archive");
        for (const name of ["WsPvClient.js", "WsPvClient.py"]) {
            assert.ok(existsSync(join(archive + ".unpacked", "dist/mainProcess/mainProcess", name)), name);
        }
        execFileSync(require("electron"), [join(__dirname, "renderer.cjs")], {
            env: { ...process.env, TDM_TEST_ASAR: archive },
            stdio: "inherit",
            timeout: 90000,
        });
    } finally {
        rmSync(output, { recursive: true, force: true });
    }
}

checkPackage().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
