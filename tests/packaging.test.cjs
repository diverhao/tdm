const { test } = require("node:test");
const assert = require("node:assert/strict");
const { matchesGlob } = require("node:path");
const { archFromString } = require("electron-builder");
const beforePack = require("../scripts/filter-host-addons.cjs");

test("cross-builds filter local optional add-ons and restore native settings for the next target", () => {
    const original = require("../package.json").build.files;
    const files = { filter: [...original] };
    const packager = { config: { files: [files] }, platformSpecificBuildOptions: {} };
    const target = (platform, arch) => beforePack({
        packager, electronPlatformName: platform, arch: archFromString(arch),
    });
    const excluded = path => files.filter.some(pattern => pattern.startsWith("!") && matchesGlob(path, pattern.slice(1)));
    for (const [platform, arch] of [
        [process.platform === "linux" ? "win32" : "linux", process.arch],
        [process.platform, process.arch === "arm64" ? "x64" : "arm64"],
    ]) {
        target(platform, arch);
        assert.equal(packager.platformSpecificBuildOptions.files, undefined);
        assert.deepEqual(files.filter.slice(0, original.length), original);
        assert.ok(excluded("node_modules/cpu-features/build/Release/cpufeatures.node"));
        assert.ok(excluded("node_modules/ssh2/lib/protocol/crypto/build/Release/sshcrypto.node"));
        assert.ok(excluded("node_modules/utf-8-validate/build/Release/validation.node"));
        assert.ok(!excluded("node_modules/utf-8-validate/prebuilds/linux-x64/utf-8-validate.node"));
        assert.ok(!excluded("node_modules/ssh2/lib/protocol/crypto.js"));
        assert.equal(new Set(files.filter).size, files.filter.length);
    }
    target(process.platform, process.arch);
    assert.deepEqual(files.filter, original);
});
