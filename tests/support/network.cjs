const { createMain, built } = require("./main.cjs");
const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE } = built("common/Epics");
const { Channel_STATES, ChannelMonitor_MASKS, ChannelMonitor_STATES, TCPTransport_STATES } = built("mainProcess/epics-tca");

// Simulate epics-tca's DBR cache, of which every reader gets a copy, and independent PVA field requests.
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
                // an IOC always sends 16 labels, the unused ones are empty
                ? { value: 1, strings: ["Closed", "Open", ...Array(14).fill("")], number_of_string_used: 2 }
                : { value: 5, precision: 2, units: "V", severity: 1, lower_display_limit: -1, upper_display_limit: 10 };
            const pva = enumType
                ? { value: { index: 0, choices: ["Closed", "Open"] } }
                : { value: 8, display: { units: "m", precision: 3 }, alarm: { severity: 2 }, timeStamp: { secondsPastEpoch: 1700000000, nanoseconds: 500000000 } };
            const monitors = new Map();
            const listen = (path, callback) => {
                const monitor = {
                    getState: () => ChannelMonitor_STATES.SUBSCRIBED, getChannel: () => channel, getPvaData: () => structuredClone(pva), getPvaType: () => pvaType, getOverrunType: () => undefined,
                    destroyHard() { monitors.delete(path); },
                };
                monitors.set(path, () => callback(monitor));
                callback(monitor);
                return monitor;
            };
            const struct = (name, fields) => ({ typeIndex: "0x80", name, fields });
            // CUSTOM is a structure of another server than an IOC, each of its fields can be written
            const typeName = enumType ? "epics:nt/NTEnum:1.0" : name === "CUSTOM" ? "" : "epics:nt/NTScalar:1.0";
            const pvaType = struct(typeName, {
                value: enumType
                    ? struct("enum_t", { index: { typeIndex: "0x22" }, choices: { typeIndex: "0x68" } })
                    : { typeIndex: name === "LONG" ? "0x23" : "0x43" },
                display: struct("display_t", { precision: { typeIndex: "0x22" } }),
            });
            const channel = {
                monitors, dbr, pva,
                getState: () => Channel_STATES.CREATED,
                getDbrType: () => enumType ? Channel_DBR_TYPE.DBR_ENUM : Channel_DBR_TYPE.DBR_DOUBLE,
                getDbrType_TIME: () => Channel_DBR_TYPE.DBR_TIME_DOUBLE,
                getDbrType_CTRL: () => Channel_DBR_TYPE.DBR_CTRL_DOUBLE,
                getDbrData: () => structuredClone(dbr),
                getTcpTransport: () => ({ getServerAddress: () => "127.0.0.1", getServerPort: () => 1234, getState: () => TCPTransport_STATES.GREETED }),
                // PV Access does not tell the client whether it may write
                getAccessRight: () => protocol === "ca" ? Channel_ACCESS_RIGHTS.READ_WRITE : Channel_ACCESS_RIGHTS.NOT_AVAILABLE,
                getValueCount: () => 1,
                get: async () => structuredClone(dbr),
                getPva: async () => structuredClone(pva),
                getPvaType: () => pvaType,
                fetchPvaType: async () => pvaType,
                createMonitor: async (_, callback, _type, _count, mask) => listen(mask === ChannelMonitor_MASKS.DBE_PROPERTY ? "properties" : "", callback),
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
