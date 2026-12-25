const { archFromString } = require("electron-builder");

// A cross-build can leave local node-gyp binaries in the dependency tree.
// These optional modules have portable fallbacks. Keep platform-tagged
// prebuilds and leave native builds untouched.
const hostBuilds = [
    "!node_modules/cpu-features/build/**",
    "!node_modules/ssh2/lib/protocol/crypto/build/**",
    "!node_modules/utf-8-validate/build/**",
];

module.exports = ({ arch, electronPlatformName, packager }) => {
    // Extend the normalized application file set. A separate exclusion-only
    // file set would implicitly include every other file in the checkout.
    const appFiles = packager.config.files.find(set => !set.from && !set.to);
    const files = appFiles.filter.filter(pattern => !hostBuilds.includes(pattern));
    const native = electronPlatformName === process.platform && arch === archFromString(process.arch);
    appFiles.filter = native ? files : [...files, ...hostBuilds];
};
