// A simulated IOC behind the channel managers of the main process. Its PVs have the types that the widgets meet, they
// can change, go away, come back with other metadata, and change their permission. It takes the place of the
// epics-tca context, so what arrives here is what would be sent to the network.
const { createMain, built, epicsTca } = require("./main.cjs");
const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE } = built("common/Epics");
const { Channel_STATES, ChannelMonitor_MASKS, ChannelMonitor_STATES, TCPTransport_STATES } = epicsTca();

const pvaTypes = {
    BOOLEAN: "0x00", FLOAT: "0x42", DOUBLE: "0x43", LONG: "0x22", INT: "0x21", STRING: "0x60", INT64: "0x23", UINT: "0x26", INT64_ARRAY: "0x2b", DOUBLE_ARRAY: "0x4b", STRING_ARRAY: "0x68",
};

class Pv {
    online = true;
    channel = undefined;
    waiting = [];

    /** @param key name with the protocol; fields: type is DOUBLE, FLOAT, LONG, INT, CHAR, STRING or ENUM, for PVA also BOOLEAN, INT64, UINT and TABLE with labels, a value like { column: [1, 2] } and columnTypes like { column: "DOUBLE_ARRAY" }, count is for CA only */
    constructor(ioc, key, fields) {
        Object.assign(this, {
            ioc, key, type: "DOUBLE", count: 1, value: 0, severity: 0, status: 0, units: "", precision: 2, labels: [],
            // for the display, for the control, and of the alarm
            limits: [0, 100], controlLimits: [0, 100], alarmLimits: [NaN, NaN],
            access: Channel_ACCESS_RIGHTS.READ_WRITE,
            // of the PVA structure, an IOC gives it a name like "epics:nt/NTScalar:1.0"
            typeName: undefined,
            // of its samples, in ms since 1970. Without it each sample is one second later than the one before, in 1990 or 2023.
            time: undefined,
            // for PVA: a complete sample of another type, for example the image of a camera
            structure: undefined,
            // for PVA: the type of the fields for which the server has left out updates before the next one
            overrunType: undefined, ...fields,
        });
        this.isPva = key.startsWith("pva://");
    }

    /** What a monitor gets */
    sample() {
        if (this.structure !== undefined) return structuredClone(this.structure);
        const { value, severity, status, isPva, type, labels, limits, controlLimits, alarmLimits } = this;
        const seconds = this.time === undefined ? undefined : Math.floor(this.time / 1000);
        const nanoseconds = seconds === undefined ? 250000000 : Math.round((this.time - seconds * 1000) * 1e6);
        if (!isPva) return { value: structuredClone(value), severity, status, secondsSinceEpoch: seconds === undefined ? 1000 + this.ioc.time++ : seconds - 631152000, nanoSeconds: nanoseconds };
        return {
            value: type === "ENUM" ? { index: value, choices: labels } : structuredClone(value),
            alarm: { severity, status, message: "" }, timeStamp: { secondsPastEpoch: seconds ?? 1700000000 + this.ioc.time++, nanoseconds },
            display: { units: this.units, precision: this.precision, limitLow: limits[0], limitHigh: limits[1] },
            control: { limitLow: controlLimits[0], limitHigh: controlLimits[1] },
            valueAlarm: { lowAlarmLimit: alarmLimits[0], highAlarmLimit: alarmLimits[1] }, ...(type === "TABLE" ? { labels } : {}),
        };
    }

    metadata() {
        const [lower_display_limit, upper_display_limit] = this.limits, [lower_ctrl_limit, upper_ctrl_limit] = this.controlLimits;
        const [lower_alarm_limit, upper_alarm_limit] = this.alarmLimits;
        const { secondsSinceEpoch, nanoSeconds, ...sample } = this.sample();
        if (this.type === "ENUM") {
            // an IOC always sends 16 labels, the unused ones are empty
            return { ...sample, strings: [...this.labels, ...Array(16 - this.labels.length).fill("")], number_of_string_used: this.labels.length };
        }
        if (this.type === "STRING") return sample;
        const precision = this.type === "DOUBLE" ? { precision: this.precision } : {};
        return {
            ...sample, ...precision, units: this.units, lower_display_limit, upper_display_limit, lower_ctrl_limit, upper_ctrl_limit,
            lower_alarm_limit, upper_alarm_limit,
        };
    }

    /** Send a sample. If the metadata is not the same as before, the monitors for it get the new one. */
    change(fields) {
        const properties = () => { const { value, severity, status, ...properties } = this.metadata(); return JSON.stringify(properties); };
        const before = properties();
        Object.assign(this, fields);
        if (!this.online) return;
        if (properties() !== before) for (const callback of this.channel?.propertyMonitors.values() ?? []) callback();
        this.post();
    }

    pvaType() {
        const scalar = typeIndex => ({ typeIndex }), limits = (...names) => ({ fields: Object.fromEntries(names.map(name => [name, scalar("0x43")])) });
        const isEnum = this.type === "ENUM", isTable = this.type === "TABLE";
        const columns = () => ({ fields: Object.fromEntries(Object.entries(this.columnTypes).map(([name, type]) => [name, scalar(pvaTypes[type])])) });
        return {
            name: this.typeName,
            fields: {
                value: isEnum ? { name: "enum_t", fields: { index: scalar("0x22"), choices: scalar("0x68") } } : isTable ? columns() : scalar(pvaTypes[this.type]),
                alarm: { fields: { severity: scalar("0x22"), status: scalar("0x22"), message: scalar("0x60") } },
                timeStamp: { fields: { secondsPastEpoch: scalar("0x23"), nanoseconds: scalar("0x22") } },
                display: { fields: { units: scalar("0x60"), precision: scalar("0x22"), limitLow: scalar("0x43"), limitHigh: scalar("0x43") } },
                control: limits("limitLow", "limitHigh"), valueAlarm: limits("lowAlarmLimit", "highAlarmLimit"), ...(isTable ? { labels: scalar("0x68") } : {}),
            },
        };
    }

    post() {
        for (const callback of this.channel?.monitors.values() ?? []) callback();
    }

    write(value, path) {
        this.ioc.writes.push(path === undefined ? [this.key, value] : [this.key, path, value]);
        if (!this.ioc.acceptsWrites) return;
        this.value = value;
        this.post();
    }

    createChannel() {
        const pv = this, monitors = new Map(), propertyMonitors = new Map(), dbrTypes = Channel_DBR_TYPE;
        const isReady = () => pv.online && pv.channel === channel;
        const listen = (callback, all = monitors, source = channel) => {
            if (!isReady()) return undefined;
            const monitor = { getState: () => ChannelMonitor_STATES.SUBSCRIBED, getChannel: () => source, getPvaData: () => pv.sample(), getPvaType: () => pv.pvaType(), getOverrunType: () => pv.overrunType, destroyHard: () => all.delete(monitor) };
            all.set(monitor, () => callback(monitor));
            callback(monitor);
            return monitor;
        };
        const channel = {
            monitors, propertyMonitors,
            getState: () => isReady() ? Channel_STATES.CREATED : Channel_STATES.RESOLVED,
            getDbrType: () => dbrTypes[`DBR_${pv.type}`],
            getDbrType_TIME: () => dbrTypes[`DBR_TIME_${pv.type}`],
            getDbrType_CTRL: () => dbrTypes[`DBR_CTRL_${pv.type}`],
            getValueCount: () => pv.count,
            getServerCaMinorVersion: () => 13,
            getDbrData: () => pv.sample(),
            getTcpTransport: () => ({
                getServerAddress: () => "127.0.0.1", getServerPort: () => 1234,
                getState: () => isReady() ? TCPTransport_STATES.GREETED : TCPTransport_STATES.DESTROYED,
            }),
            // PV Access does not tell the client whether it may write
            getAccessRight: () => pv.isPva ? Channel_ACCESS_RIGHTS.NOT_AVAILABLE : pv.access,
            get: async (_, type) => !isReady() ? undefined : type === channel.getDbrType_CTRL() ? pv.metadata() : pv.sample(),
            getPva: async () => isReady() ? pv.sample() : undefined,
            getPvaType: () => pv.pvaType(),
            fetchPvaType: async () => isReady() ? pv.pvaType() : undefined,
            createMonitor: async (_, callback, _type, _count, mask) => mask === ChannelMonitor_MASKS.DBE_PROPERTY
                ? listen(callback, propertyMonitors, { getDbrData: () => pv.metadata() }) : listen(callback),
            createMonitorPva: async (_, _path, callback) => listen(callback),
            async put(value) {
                if (!isReady() || pv.ioc.refusesWrites) return undefined;
                pv.write(value);
                return 1;
            },
            async putPva(path, [value]) {
                if (!isReady() || pv.ioc.refusesWrites) return { type: 2, message: "not connected" };
                pv.write(value, path);
                return { type: 0 };
            },
            async destroyHard() {
                if (pv.channel === channel) pv.channel = undefined;
                monitors.clear();
                propertyMonitors.clear();
            },
        };
        return channel;
    }
}

/**
 * @param pvs the PVs by their name with the protocol, see Pv. A PV that is not in it is never found.
 */
function createIoc(pvs) {
    // without acceptsWrites the PVs keep their values, with refusesWrites nothing can be sent to them
    const ioc = { writes: [], time: 0, acceptsWrites: true, refusesWrites: false };
    const all = new Map(Object.entries(pvs).map(([key, fields]) => [key, new Pv(ioc, key, fields)]));
    const context = {
        getChannel: (name, protocol) => all.get(`${protocol}://${name}`)?.channel,
        createChannel(name, protocol) {
            const pv = all.get(`${protocol}://${name}`);
            if (!pv) return new Promise(() => {});
            pv.channel ??= pv.createChannel();
            return pv.online ? Promise.resolve(pv.channel) : new Promise(resolve => pv.waiting.push(resolve));
        },
    };
    const get = key => all.get(key) ?? (() => { throw new Error("no PV " + key); })();
    return Object.assign(ioc, createMain(context), {
        /** Change the value, the severity or other fields, and send a sample. */
        set(key, fields) {
            get(key).change(fields);
        },
        /** How many monitors a PV has. TDM has a value of each one, without it nothing is written. */
        countMonitors: key => get(key).channel?.monitors.size ?? 0,
        /** How many monitors for changed metadata a CA PV has */
        countPropertyMonitors: key => get(key).channel?.propertyMonitors.size ?? 0,
        /** The IOC goes away. */
        disconnect(key) {
            const pv = get(key);
            pv.online = false;
            pv.channel?.destroySoftCallback?.();
        },
        /** It comes back, maybe with another value or database. The library subscribes again by itself. */
        reconnect(key, fields) {
            const pv = Object.assign(get(key), fields, { online: true });
            for (const resolve of pv.waiting.splice(0)) resolve(pv.channel);
            pv.post();
        },
        setAccess(key, access) {
            const pv = Object.assign(get(key), { access });
            pv.channel?.accessRightCallback?.();
        },
    });
}

module.exports = { createIoc };
