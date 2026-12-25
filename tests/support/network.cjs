const { createMain, built } = require("./main.cjs");
const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE } = built("common/Epics");

// Simulate epics-tca's mutable DBR cache and independent PVA field requests.
// The optional PVXS suite exercises the actual network library and IOC.
function network(dbd) {
    const connections = new Map();
    const creations = [], writes = [], cancellations = [];
    const context = {
        getChannel: (name, protocol) => connections.get(protocol + "://" + name),
        async createChannel(name, protocol) {
            const key = protocol + "://" + name;
            creations.push(key);
            const enumType = name === "STATE";
            const dbr = enumType
                ? { value: 1, strings: ["Closed", "Open"], number_of_string_used: 2 }
                : { value: 5, precision: 2, units: "V", severity: 1, lower_display_limit: -1, upper_display_limit: 10 };
            const pva = enumType
                ? { value: { index: 0, choices: ["Closed", "Open"] } }
                : { value: 8, display: { units: "m", precision: 3 }, alarm: { severity: 2 }, timeStamp: { secondsPastEpoch: 1700000000, nanoseconds: 500000000 } };
            const monitors = new Map();
            const listen = (path, callback) => {
                const monitor = {
                    getChannel: () => channel, getPvaData: () => pva,
                    destroyHard() { monitors.delete(path); },
                };
                monitors.set(path, () => callback(monitor));
                callback(monitor);
                return monitor;
            };
            const channel = {
                monitors, dbr, pva,
                getDbrType: () => enumType ? Channel_DBR_TYPE.DBR_ENUM : Channel_DBR_TYPE.DBR_DOUBLE,
                getDbrType_TIME: () => Channel_DBR_TYPE.DBR_TIME_DOUBLE,
                getDbrType_CTRL: () => Channel_DBR_TYPE.DBR_CTRL_DOUBLE,
                getDbrData: () => dbr,
                getTcpTransport: () => ({ getServerAddress: () => "127.0.0.1", getServerPort: () => 1234 }),
                getAccessRight: () => Channel_ACCESS_RIGHTS.READ_WRITE,
                getValueCount: () => 1,
                get: async () => dbr,
                getPva: async () => pva,
                fetchPvaType: async () => ({
                    name: enumType ? "epics:nt/NTEnum:1.0" : "epics:nt/NTScalar:1.0",
                    fields: {
                        value: enumType
                            ? { name: "enum_t", fields: { index: { typeIndex: "0x22" }, choices: { typeIndex: "0x68" } } }
                            : { typeIndex: name === "LONG" ? "0x23" : "0x43" },
                        display: { fields: { precision: { typeIndex: "0x22" } } },
                    },
                }),
                createMonitor: async (_, callback) => listen("", callback),
                createMonitorPva: async (_, path, callback) => listen(path, callback),
                async put(value, _, waitNotify) {
                    writes.push({ key, value, waitNotify });
                    dbr.value = value;
                    monitors.get("")?.();
                    return 1;
                },
                async putPva(path, [value]) {
                    writes.push({ key, path, value });
                    const parts = path.split(".");
                    const field = parts.pop();
                    parts.reduce((obj, part) => obj[part], pva)[field] = value;
                    for (const callback of monitors.values()) callback();
                    return { type: 0 };
                },
                async destroyHard() {
                    connections.delete(key);
                    cancellations.push(key);
                },
            };
            connections.set(key, channel);
            return channel;
        },
    };
    return { ...createMain(context, dbd), context, connections, creations, writes, cancellations };
}

module.exports = { network };
