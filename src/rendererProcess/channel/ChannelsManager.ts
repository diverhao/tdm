import { CaChannel } from "./CaChannel";
import { GlbChannel } from "./GlbChannel";
import { LocChannel } from "./LocChannel";
import { PvaChannel } from "./PvaChannel";
import {
    channelPrefixes, ChannelProtocol, ChannelSeverity, getChannelProtocol, isIaValue,
    normalizeChannelName, stringifyChannelData, stripIaDeclaration, type_IaValue, type_pva_value,
} from "../../common/Epics";
import type { Root } from "../helperWidgets/Root/Root";
import type { IpcManagerOnDisplayWindow } from "../windows/DisplayWindow/IpcManagerOnDisplayWindow";
import { ChannelState } from "../global/GlobalVariables";
import { ChannelPropertyGetters } from "./ChannelPropertyGetters";
import { ChannelCreator } from "./ChannelCreator";
import { IO_TYPE, ReadWriteIos } from "./ReadWriteIos";
import { Log } from "../../common/Log";

export type RendererChannel = CaChannel | PvaChannel | LocChannel | GlbChannel;

/** Per-display registry shared by widgets, rules, and utility windows. */
export class ChannelsManager {
    /**
     * All channels in this display window, one object per channel.
     *
     * Key: normalized channel name, i.e. protocol prefix plus bare name, with no
     * initial value or enum choices (e.g. `ca://ABC`, `loc://ABC`).
     * Value: the channel object shared by every widget that uses that channel.
     *
     * Access it through {@link getChannels} or {@link getChannel}.
     */
    private readonly _channels = new Map<string, RendererChannel>();
    private readonly _ios = ReadWriteIos.getInstance();
    private readonly _connecting = new Set<RendererChannel>();


    private readonly _root: Root;
    private readonly _channelPropertyGetters: ChannelPropertyGetters;
    private readonly _channelCreator: ChannelCreator;

    constructor(root: Root) {
        this._root = root;
        this._channelPropertyGetters = new ChannelPropertyGetters(this);
        this._channelCreator = new ChannelCreator(this);
    }

    // ---------- wrapper channel creation and destruction ------------

    /**
     * Get or create a channel for a widget and register the widget as a user.
     *
     * @see ChannelCreator.createChannel
     */
    createChannel = (channelName: string, widgetKey: string) => {
        return this.getChannelCreator().createChannel(channelName, widgetKey);
    };

    /**
     * Release a widget's use of a channel and remove it when no users remain.
     *
     * @see ChannelCreator.destroyChannel
     */
    destroyChannel = (channelName: string, widgetKey: string) => {
        return this.getChannelCreator().destroyChannel(channelName, widgetKey);
    };

    // ---------- wrapper channel property getters ------------

    /**
     * Return the channel's access rights, or `undefined` if the channel is missing.
     *
     * @see ChannelPropertyGetters.getAccessRight
     */
    getAccessRight = (channelName: string) => {
        return this.getChannelPropertyGetters().getAccessRight(channelName);
    };

    /**
     * Return the display value, using enum indices instead of labels when `raw` is true.
     *
     * @see ChannelPropertyGetters.getValueForDisplay
     */
    getValueForDisplay = (channelName: string, raw: boolean = false) => {
        return this.getChannelPropertyGetters().getValueForDisplay(channelName, raw);
    };

    /**
     * Return the channel's alarm severity, or `undefined` if the channel is missing.
     *
     * @see ChannelPropertyGetters.getSeverity
     */
    getSeverity = (channelName: string) => {
        return this.getChannelPropertyGetters().getSeverity(channelName);
    };

    /**
     * Return the channel's alarm severity label.
     *
     * @see ChannelPropertyGetters.getSeverityStr
     */
    getSeverityStr = (channelName: string) => {
        return this.getChannelPropertyGetters().getSeverityStr(channelName);
    };

    /**
     * Return the channel's alarm status.
     *
     * @see ChannelPropertyGetters.getStatus
     */
    getStatus = (channelName: string) => {
        return this.getChannelPropertyGetters().getStatus(channelName);
    };

    /**
     * Return the channel's alarm status label.
     *
     * @see ChannelPropertyGetters.getStatusStr
     */
    getStatusStr = (channelName: string) => {
        return this.getChannelPropertyGetters().getStatusStr(channelName);
    };

    /**
     * Return the channel's engineering units.
     *
     * @see ChannelPropertyGetters.getUnit
     */
    getUnit = (channelName: string) => {
        return this.getChannelPropertyGetters().getUnit(channelName);
    };

    /**
     * Return the channel's access-right label.
     *
     * @see ChannelPropertyGetters.getAccessRightStr
     */
    getAccessRightStr = (channelName: string) => {
        return this.getChannelPropertyGetters().getAccessRightStr(channelName);
    };

    /**
     * Return the channel's upper display limit.
     *
     * @see ChannelPropertyGetters.getUpperDisplayLimit
     */
    getUpperDisplayLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getUpperDisplayLimit(channelName);
    };

    /**
     * Return the channel's lower display limit.
     *
     * @see ChannelPropertyGetters.getLowerDisplayLimit
     */
    getLowerDisplayLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getLowerDisplayLimit(channelName);
    };

    /**
     * Return the channel's upper warning threshold.
     *
     * @see ChannelPropertyGetters.getUpperWarningLimit
     */
    getUpperWarningLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getUpperWarningLimit(channelName);
    };

    /**
     * Return the channel's lower warning threshold.
     *
     * @see ChannelPropertyGetters.getLowerWarningLimit
     */
    getLowerWarningLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getLowerWarningLimit(channelName);
    };

    /**
     * Return the channel's upper control limit.
     *
     * @see ChannelPropertyGetters.getUpperCtrlLimit
     */
    getUpperCtrlLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getUpperCtrlLimit(channelName);
    };

    /**
     * Return the channel's lower control limit.
     *
     * @see ChannelPropertyGetters.getLowerCtrlLimit
     */
    getLowerCtrlLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getLowerCtrlLimit(channelName);
    };

    /**
     * Return the channel's upper alarm threshold.
     *
     * @see ChannelPropertyGetters.getUpperAlarmLimit
     */
    getUpperAlarmLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getUpperAlarmLimit(channelName);
    };

    /**
     * Return the channel's lower alarm threshold.
     *
     * @see ChannelPropertyGetters.getLowerAlarmLimit
     */
    getLowerAlarmLimit = (channelName: string) => {
        return this.getChannelPropertyGetters().getLowerAlarmLimit(channelName);
    };

    /**
     * Return the channel's timestamp as an EpicsDate.
     *
     * @see ChannelPropertyGetters.getTimeStamp
     */
    getTimeStamp = (channelName: string) => {
        return this.getChannelPropertyGetters().getTimeStamp(channelName);
    };

    /**
     * Return the channel's numeric display precision.
     *
     * @see ChannelPropertyGetters.getPrecision
     */
    getPrecision = (channelName: string) => {
        return this.getChannelPropertyGetters().getPrecision(channelName);
    };

    /**
     * Return the channel's enum choice labels.
     *
     * @see ChannelPropertyGetters.getEnumChoices
     */
    getEnumChoices = (channelName: string) => {
        return this.getChannelPropertyGetters().getEnumChoices(channelName);
    };

    /**
     * Return the number of enum labels reported by the channel.
     *
     * @see ChannelPropertyGetters.getNumerOfStringsUsed
     */
    getNumerOfStringsUsed = (channelName: string) => {
        return this.getChannelPropertyGetters().getNumerOfStringsUsed(channelName);
    };

    /**
     * Return the channel's live set of associated widget keys.
     *
     * @see ChannelPropertyGetters.getWidgetKeys
     */
    getWidgetKeys = (channelName: string) => {
        return this.getChannelPropertyGetters().getWidgetKeys(channelName);
    };

    /**
     * Return the name stored by the resolved channel.
     *
     * @see ChannelPropertyGetters.getChannelName
     */
    getChannelName = (channelName: string) => {
        return this.getChannelPropertyGetters().getChannelName(channelName);
    };

    /**
     * Return the channel's connection state.
     *
     * @see ChannelPropertyGetters.getState
     */
    getState = (channelName: string) => {
        return this.getChannelPropertyGetters().getState(channelName);
    };

    /**
     * Return the channel's server address.
     *
     * @see ChannelPropertyGetters.getServerAddr
     */
    getServerAddr = (channelName: string) => {
        return this.getChannelPropertyGetters().getServerAddr(channelName);
    };

    /**
     * Report whether the channel is connected, or return `undefined` if it is missing.
     *
     * @see ChannelPropertyGetters.isConnected
     */
    isConnected = (channelName: string) => {
        return this.getChannelPropertyGetters().isConnected(channelName);
    };

    /**
     * Return the live DBR data cache for a CA channel.
     *
     * @see ChannelPropertyGetters.getDbrData
     */
    getDbrData = (channelName: string) => {
        return this.getChannelPropertyGetters().getDbrData(channelName);
    };

    /**
     * Return the native value element count for a CA channel.
     *
     * @see ChannelPropertyGetters.getValueCount
     */
    getValueCount = (channelName: string) => {
        return this.getChannelPropertyGetters().getValueCount(channelName);
    };

    /**
     * Return the native DBR value type for a CA channel.
     *
     * @see ChannelPropertyGetters.getValueType
     */
    getValueType = (channelName: string) => {
        return this.getChannelPropertyGetters().getValueType(channelName);
    };

    /**
     * Return the cached type description for a PVA channel.
     *
     * @see ChannelPropertyGetters.getPvaType
     */
    getPvaType = (channelName: string) => {
        return this.getChannelPropertyGetters().getPvaType(channelName);
    };

    /**
     * Return the cached data for a PVA channel.
     *
     * @see ChannelPropertyGetters.getPvaData
     */
    getPvaData = (channelName: string) => {
        return this.getChannelPropertyGetters().getPvaData(channelName);
    };

    /**
     * Return the field path requested by a PVA channel.
     *
     * @see ChannelPropertyGetters.getPvRequest
     */
    getPvRequest = (channelName: string) => {
        return this.getChannelPropertyGetters().getPvRequest(channelName);
    };

    /**
     * Return the value field path relative to a PVA channel's PV request.
     *
     * @see ChannelPropertyGetters.getValuePvRequest
     */
    getValuePvRequest = (channelName: string) => {
        return this.getChannelPropertyGetters().getValuePvRequest(channelName);
    };

    /**
     * Return a PVA field's type at a path relative to the channel's PV request.
     *
     * @see ChannelPropertyGetters.getPvaFieldType
     */
    getPvaFieldType = (channelName: string, subPvRequest: string = "") => {
        return this.getChannelPropertyGetters().getPvaFieldType(channelName, subPvRequest);
    };

    /**
     * Return a PVA field's data at a path relative to the channel's PV request.
     *
     * @see ChannelPropertyGetters.getPvaFieldData
     */
    getPvaFieldData = (channelName: string, subPvRequest: string = "") => {
        return this.getChannelPropertyGetters().getPvaFieldData(channelName, subPvRequest);
    };

    /**
     * Return the normative type reported by a PVA channel.
     *
     * @see ChannelPropertyGetters.getNtType
     */
    getNtType = (channelName: string) => {
        return this.getChannelPropertyGetters().getNtType(channelName);
    };

    /**
     * Return the severity configured for a PVA channel's lower alarm limit.
     *
     * @see ChannelPropertyGetters.getLowerAlarmSeverity
     */
    getLowerAlarmSeverity = (channelName: string) => {
        return this.getChannelPropertyGetters().getLowerAlarmSeverity(channelName);
    };

    /**
     * Return the severity configured for a PVA channel's upper alarm limit.
     *
     * @see ChannelPropertyGetters.getUpperAlarmSeverity
     */
    getUpperAlarmSeverity = (channelName: string) => {
        return this.getChannelPropertyGetters().getUpperAlarmSeverity(channelName);
    };

    /**
     * Return the severity configured for a PVA channel's lower warning limit.
     *
     * @see ChannelPropertyGetters.getLowerWarningSeverity
     */
    getLowerWarningSeverity = (channelName: string) => {
        return this.getChannelPropertyGetters().getLowerWarningSeverity(channelName);
    };

    /**
     * Return the severity configured for a PVA channel's upper warning limit.
     *
     * @see ChannelPropertyGetters.getUpperWarningSeverity
     */
    getUpperWarningSeverity = (channelName: string) => {
        return this.getChannelPropertyGetters().getUpperWarningSeverity(channelName);
    };

    /**
     * Return the value-alarm hysteresis for a PVA channel.
     *
     * @see ChannelPropertyGetters.getHysteresis
     */
    getHysteresis = (channelName: string) => {
        return this.getChannelPropertyGetters().getHysteresis(channelName);
    };

    /**
     * Return the timestamp user tag for a PVA channel.
     *
     * @see ChannelPropertyGetters.getTimeStampUserTag
     */
    getTimeStampUserTag = (channelName: string) => {
        return this.getChannelPropertyGetters().getTimeStampUserTag(channelName);
    };

    /**
     * Return the display window ID associated with a local or global channel.
     *
     * @see ChannelPropertyGetters.getDisplayWindowId
     */
    getDisplayWindowId = (channelName: string) => {
        return this.getChannelPropertyGetters().getDisplayWindowId(channelName);
    };

    /**
     * Return the raw channel value without display formatting.
     *
     * @see ChannelPropertyGetters.getValue
     */
    getValue = (channelName: string) => {
        return this.getChannelPropertyGetters().getValue(channelName);
    };

    // ------------- getters ----------------

    getRoot = (): Root => {
        return this._root;
    };

    getChannelCreator = (): ChannelCreator => {
        return this._channelCreator;
    };

    getChannelPropertyGetters = (): ChannelPropertyGetters => {
        return this._channelPropertyGetters;
    };

    /**
     * Determine a channel's protocol from its name prefix.
     *
     * - `ca://`  → `ChannelProtocol.CA`
     * - `pva://` → `ChannelProtocol.PVA`
     * - `loc://` → `ChannelProtocol.LOC`
     * - `glb://` → `ChannelProtocol.GLB`
     *
     * A name without one of these prefixes uses the profile's
     * "EPICS Custom Environment" → "Default Protocol" setting (`CA` or `PVA`).
     * If that setting is missing or has any other value, CA is used.
     *
     * Only the prefix is checked; the rest of the name is not validated. An
     * unknown prefix such as `xyz://ABC` is treated as having no prefix.
     *
     * @param channelName macro-expanded, trimmed channel name
     * @returns the channel's protocol; never `undefined`
     */
    getProtocol = (name: string) => getChannelProtocol(name, this.defaultProtocol(name));

    private defaultProtocol(name: string) {
        if (/^(ca|pva|loc|glb):\/\//.test(name.trim())) return undefined;
        return this.getRoot().getDisplayWindowClient().getProfileEntry("EPICS Custom Environment", "Default Protocol");
    }

    expandName(name: string) {
        if (!name.includes("$")) return name.trim();
        const canvas = this.getRoot().getWidgetsManager().getCanvasWidget();
        return canvas.getAllMacros().apply(name).trim();
    }

    /** CA severity and internal .PROC are views of a base PV. */
    keyFor(name: string) {
        if (!name) return undefined;
        if (this._channels.has(name)) return name;
        const expanded = this.expandName(name);
        const key = normalizeChannelName(expanded, this.defaultProtocol(expanded));
        if (key?.startsWith("ca://") && key.endsWith(".SEVR")) return key.slice(0, -5);
        if ((key?.startsWith("loc://") || key?.startsWith("glb://")) && key.endsWith(".PROC")) return key.slice(0, -5);
        return key;
    }

    private keyOf(channel: RendererChannel) {
        return channelPrefixes[channel.protocol] + channel.getChannelName();
    }

    /** .SEVR shares the underlying CA monitor but is a read-only view of its alarm. */
    isSeverityView(name: string, channel: RendererChannel) {
        return channel instanceof CaChannel && this.expandName(name).endsWith(".SEVR");
    }

    /** Resolve a widget name, which may omit its protocol or include an initializer. */
    findChannel(name: string) {
        if (!name) return undefined;
        const key = this.keyFor(name);
        return key ? this.getChannel(key) : undefined;
    }

    getIpc = () => this.getRoot().getDisplayWindowClient().getIpcManager();

    async request<T>(channel: RendererChannel, type: IO_TYPE, timeout: number,
        send: (ipc: IpcManagerOnDisplayWindow, ioId: number) => void): Promise<T | undefined> {
        if (this.getChannel(this.keyOf(channel)) !== channel) return undefined;
        const id = this._ios.addIo(channel, type, timeout);
        const pending = this._ios.getIoPromise<T>(id);
        try {
            send(this.getIpc(), id);
            return await pending;
        } catch (error) {
            this._ios.rejectIo(id, String(error));
            return undefined;
        }
    }

    /** Return only the exact owner of a pending operation, even after a TDL reload. */
    channelForReply(name: string, id?: number) {
        const channel = this.getChannel(name);
        if (channel && (id === undefined || this._ios.belongsTo(id, channel))) return channel;
        return undefined;
    }

    finishRequest(id: number | undefined, result: unknown) {
        if (id !== undefined) this._ios.resolveIo(id, result);
    }

    /** Return true precisely once, when the last widget releases this channel. */
    release(channel: RendererChannel, widgetKey: string): boolean {
        const key = this.keyOf(channel);
        if (this.getChannel(key) !== channel || !channel.getWidgetKeys().delete(widgetKey)) return false;
        if (channel.getWidgetKeys().size !== 0) return false;
        this._channels.delete(key);
        this._connecting.delete(channel);
        this._ios.rejectChannelIos(channel);
        channel.setState(ChannelState.NOT_CONNECTED);
        return true;
    }

    destroyAllChannels() {
        for (const channel of this._channels.values()) {
            for (const key of channel.getWidgetKeys()) channel.destroy(key);
        }
    }

    destroyWidgetChannels(widgetKey: string) {
        for (const channel of this._channels.values()) channel.destroy(widgetKey);
    }

    /** Start monitoring after this particular channel has received its metadata. */
    connectChannel(name: string, widgetKey: string) {
        const channel = this.createChannel(name, widgetKey);
        if (channel) void this.startMonitor(channel);
        return channel;
    }

    private async startMonitor(channel: RendererChannel) {
        if (this._connecting.has(channel)) return;
        this._connecting.add(channel);
        if (await channel.getMeta() && this.getChannel(this.keyOf(channel)) === channel) {
            channel.monitor();
        } else {
            this._connecting.delete(channel);
        }
    }

    /** Register declarations before references, even if a reference occurs first in the TDL. */
    connectAllChannels(widgetKeys?: Iterable<string>) {
        const widgets = this.getRoot().getWidgetsManager();
        const entries: [string, string][] = [];
        for (const key of widgetKeys ?? widgets.getBaseWidgets().keys()) {
            const widget = widgets.getBaseWidget(key);
            if (!widget) continue;
            for (const raw of widget.getChannelNamesLevel3()) {
                const name = this.expandName(raw);
                if (name !== stripIaDeclaration(name)) {
                    this.createChannel(name, key);
                }
                entries.push([name, key]);
            }
        }
        for (const [name, key] of entries) this.connectChannel(name, key);
    }

    /** Map a PVA value to the scalar/array types supported by ordinary display widgets. */
    getWidgetValue(name: string, raw = false): type_IaValue | undefined {
        if (this.getRoot().getWindowState().isEditing()) return name;
        const channel = this.findChannel(name);
        if (!channel?.isConnected()) return undefined;
        if (this.isSeverityView(name, channel)) return channel.getSeverity();
        const value = channel.getValueForDisplay(raw);
        if (value === undefined || isIaValue(value)) return value;
        if (typeof value === "boolean") return Number(value);
        if (typeof value === "bigint") return value.toString();
        if (Array.isArray(value)) return value.map(String);
        return stringifyChannelData(value);
    }

    getWidgetSeverity(name: string): ChannelSeverity {
        if (this.getRoot().getWindowState().isEditing()) return ChannelSeverity.NO_ALARM;
        const channel = this.findChannel(name);
        if (!channel?.isConnected()) return ChannelSeverity.NOT_CONNECTED;
        const severity = channel.getSeverity();
        return severity > 3 ? ChannelSeverity.INVALID : Number(severity);
    }

    /** One-shot requests use a separate owner so they cannot remove an existing monitor. */
    async readChannel(name: string, widgetKey: string, timeout = 1) {
        const owner = widgetKey + ":read:" + this.nextRead++;
        const channel = this.createChannel(name, owner);
        if (!channel) return undefined;
        try {
            if (channel instanceof CaChannel && this.isSeverityView(name, channel)) {
                return (await channel.get(timeout))?.severity;
            }
            let sample = await channel.get(timeout);
            if (channel instanceof PvaChannel && sample !== undefined) {
                // A GET returns data rooted at the PV, even for a field request.
                sample = channel.getPvaFieldData("", sample);
            }
            if (sample !== null && typeof sample === "object" && "value" in sample) return sample.value;
            return sample;
        } finally {
            channel.destroy(owner);
        }
    }
    private nextRead = 0;

    /** Resolve the native type before parsing terminal input and wait for the write acknowledgement. */
    async writeAndReadChannel(name: string, input: string, widgetKey: string, timeout = 1) {
        const owner = widgetKey + ":write:" + this.nextRead++;
        const channel = this.createChannel(name, owner);
        if (!channel) return undefined;
        try {
            if (!await channel.getMeta(timeout) || !await this.put(name, input)) return undefined;
            if (await channel.get(timeout) === undefined) return undefined;
            return channel.getValue();
        } finally {
            channel.destroy(owner);
        }
    }


    put(name: string, value: type_IaValue) {
        const channel = this.findChannel(name);
        if (!channel || this.isSeverityView(name, channel) || !this.getRoot().getDisplayWindowClient().allowPut()) return Promise.resolve(false);
        if (channel instanceof LocChannel || channel instanceof GlbChannel) return channel.put(value, this.expandName(name).endsWith(".PROC"));
        return channel.put(String(value));
    }

    /**
     * Get all channels in this display window.
     *
     * The map pairs each normalized channel name with its channel object. A
     * normalized name always has its protocol prefix (`ca://`, `pva://`, `loc://`
     * or `glb://`) and nothing else: no initial value, enum choices or other
     * metadata. For example:
     *
     * - `ABC` (default protocol is CA) → `ca://ABC`
     * - `pva://ABC` → `pva://ABC`
     * - `loc://ABC:["OFF", "ON"] = 1` → `loc://ABC`
     *
     * This is the live map, not a copy: changing it changes the manager's state.
     *
     * @returns map from normalized channel name to channel object
     */
    getChannels = (): Map<string, RendererChannel> => {
        return this._channels;
    }

    /**
     * Look up an existing channel. Never creates a channel.
     *
     * The name must already be normalized (see {@link getChannels}): protocol
     * prefix plus bare name, e.g. `ca://ABC` or `loc://ABC`. The name is used
     * as-is, so `ABC` or `loc://ABC = 3` will not match.
     *
     * @param channelName normalized channel name
     * @returns the channel, or `undefined` if there is no such channel
     */
    getChannel = (channelName: string): RendererChannel | undefined => {
        return this.getChannels().get(channelName);
    }
    // --------------------------


    /**
     * Copy a widget's channel names to the clipboard as a pretty-printed JSON
     * array. Triggered by the "copy-widget-pv-names" context menu command.
     *
     * The names come from {@link BaseWidget.getChannelNames}, so they depend on
     * the display mode:
     *
     * - editing: the names as typed in the widget, e.g. `loc://ABC$(SYS) = 3`
     * - operating: macros expanded and local/global initial values or enum
     *   choices stripped, e.g. `loc://ABC1`
     *
     * Selected widgets are found too. If the key does not belong to a base
     * widget (e.g. Canvas, or no widget at all), logs an error and copies
     * nothing. Clipboard errors are also logged, not thrown.
     *
     * @param widgetKey key of the widget whose channel names to copy
     */
    copyWidgetChannelNames = async (widgetKey: string) => {
        const widget = this.getRoot().getWidgetsManager().getBaseWidget(widgetKey);
        if (widget) {
            const channelNames = widget.getChannelNames();
            try {
                await navigator.clipboard.writeText(JSON.stringify(channelNames, null, 4));
            } catch (e) {
                Log.error("Failed to copy channel names of widget", widgetKey, "to clipboard:", e);
            }
        } else {
            Log.error("Failed to copy channel names: no base widget with key", widgetKey);
        }
    };

    /**
     * Copy the current values of a widget's channels to the clipboard as a
     * pretty-printed JSON object, keyed by channel name. Triggered by the
     * "copy-widget-pv-values" context menu command.
     *
     * Only works in operating mode. In editing mode it returns without copying
     * anything.
     *
     * The keys are the widget's operating-mode channel names (see
     * {@link copyWidgetChannelNames}): macros expanded, initial values and enum
     * choices stripped. A channel is left out of the result if it is not found
     * (see {@link getChannel}) or has no value yet.
     *
     * Selected widgets are found too. If the key does not belong to a base
     * widget (e.g. Canvas, or no widget at all), logs an error and copies
     * nothing. Clipboard errors are also logged, not thrown.
     *
     * @param widgetKey key of the widget whose channel values to copy
     */
    copyWidgetChannelValues = async (widgetKey: string) => {

        // must in operating mode
        const root = this.getRoot();
        if (root.getWindowState().isEditing()) {
            return;
        }

        const widget = this.getRoot().getWidgetsManager().getBaseWidget(widgetKey);
        if (widget) {
            const channelNames = widget.getChannelNames();
            await this.copyValues(channelNames);
        } else {
            Log.error("Failed to copy channel values: no base widget with key", widgetKey);
        }
    };

    /** Copy data for the PV table without adding UI fields to a live channel cache. */
    getSnapshot(name: string) {
        const channel = this.findChannel(name);
        if (!channel?.isConnected()) return undefined;
        if (channel instanceof CaChannel) {
            const data = { ...channel.getDbrData() };
            if (this.isSeverityView(name, channel)) data.value = channel.getSeverity();
            return data;
        }
        if (channel instanceof PvaChannel) {
            const data = channel.getPvaFieldData();
            return data && typeof data === "object" && !Array.isArray(data) ? { ...data } : { value: data };
        }
        const ms = channel.getTimeStamp().getEpicsTimeMs();
        return {
            value: channel.getValue(), enumChoices: channel.getEnumChoices(),
            secondsSinceEpoch: Math.floor(ms / 1000), nanoSeconds: (ms % 1000) * 1e6,
        };
    }

    private async copyValues(names: Iterable<string>) {
        const result: Record<string, type_pva_value> = {};
        for (const name of names) {
            const channel = this.findChannel(name);
            if (!channel?.isConnected()) continue;
            const value = this.isSeverityView(name, channel) ? channel.getSeverity() : channel.getValue();
            if (value !== undefined) result[name] = value;
        }
        try {
            await navigator.clipboard.writeText(stringifyChannelData(result, 4));
        } catch (error) {
            Log.error("Failed to copy channel values", error);
        }
    }

    copyAllChannelValues = () => this.copyValues(this.getChannels().keys());

    copyAllChannelNames = async () => {
        try {
            await navigator.clipboard.writeText(JSON.stringify([...this.getChannels().keys()], null, 4));
        } catch (error) {
            Log.error("Failed to copy channel names", error);
        }
    };
}
