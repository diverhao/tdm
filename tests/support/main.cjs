// Use a single copy of the main-process classes so instanceof checks also
// exercise the packaged application when the Electron test is run from CI.
const { join, resolve } = require("node:path");
const archive = process.env.TDM_TEST_ASAR;
const dist = archive ? join(archive, "dist") : resolve(__dirname, "../../dist");
const built = name => require(join(dist, name));
// the EPICS client that the program uses
const library = archive ? join(archive, "node_modules/epics-tca") : resolve(__dirname, "../../node_modules/epics-tca");
/** @param name a file of the library, for example "Context/Context" */
const epicsTca = (name = "index") => require(join(library, "lib", name));
const { ChannelAgentsManager } = built("mainProcess/channel/ChannelAgentsManager");

function createMain(context, dbd = {}) {
    const profile = {
        defaultProtocol: "CA", disablePut: "No",
        getDisablePut: () => profile.disablePut,
        getSearchPaths: () => undefined,
        getEntry: (_, entry) => entry === "Default Protocol" ? profile.defaultProtocol : undefined,
    };
    const main = {
        getProfiles: () => ({ getSelectedProfile: () => profile }),
        getChannelAgentsManager: () => agents,
    };
    const agents = new ChannelAgentsManager(main, () => dbd);
    if (context) agents.getContext = () => context;
    return { main, agents, profile };
}

module.exports = { createMain, built, epicsTca, dist };
