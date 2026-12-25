import type { ChannelsManager } from "./ChannelsManager";
import { Channel_ACCESS_RIGHTS } from "../../common/Epics";
import { CaChannel } from "./CaChannel";
import { GlbChannel } from "./GlbChannel";
import { LocChannel } from "./LocChannel";
import { PvaChannel } from "./PvaChannel";

/**
 * Expose renderer-side channel properties through a shared ChannelsManager.
 *
 * Widget names resolve against the same keys used by the channel creator.
 * Getters delegate to the registered channel without fetching new data, preserving
 * its editing-mode behavior and fallback values. Missing channels return
 * `undefined`; protocol-specific getters also return `undefined` for other channel
 * types. Returned objects and collections are not copied.
 */
export class ChannelPropertyGetters {
    private readonly _channelsManager: ChannelsManager;

    /**
     * Create property accessors backed by the supplied channel registry.
     *
     * @param channelsManager Manager used to resolve channel names.
     */
    constructor(channelsManager: ChannelsManager) {
        this._channelsManager = channelsManager;
    }

    /**
     * Return the manager used for channel lookups.
     *
     * @returns The manager supplied to the constructor.
     */
    getChannelsManager = (): ChannelsManager => {
        return this._channelsManager;
    };


    /**
     * Return the channel's access-right value.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns Access rights, or `undefined` if the channel is missing.
     */
    getAccessRight = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        const access = channel.getAccessRight();
        if (this.getChannelsManager().isSeverityView(channelName, channel)) {
            if (access === Channel_ACCESS_RIGHTS.READ_WRITE) return Channel_ACCESS_RIGHTS.READ_ONLY;
            if (access === Channel_ACCESS_RIGHTS.WRITE_ONLY) return Channel_ACCESS_RIGHTS.NO_ACCESS;
        }
        return access;
    }

    // Cached channel properties use normalized names, just like getChannel.
    // Missing channels return undefined; all other values come from the channel.

    /**
     * Return the channel value formatted for display.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @param raw Whether to use an enum's numeric index instead of its label; defaults to `false`.
     * @returns The display value, or `undefined` if the channel is missing.
     */
    getValueForDisplay = (channelName: string, raw: boolean = false) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        if (this.getChannelsManager().isSeverityView(channelName, channel)) {
            return this.getChannelsManager().getWidgetValue(channelName);
        }
        return channel.getValueForDisplay(raw);
    }

    /**
     * Return the channel's alarm severity.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The alarm severity value, or `undefined` if the channel is missing.
     */
    getSeverity = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getSeverity();
    }

    /**
     * Return the channel's alarm severity as text.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The alarm severity label, or `undefined` if the channel is missing.
     */
    getSeverityStr = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getSeverityStr();
    }

    /**
     * Return the channel's alarm status.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The alarm status value, or `undefined` if the channel is missing.
     */
    getStatus = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getStatus();
    }

    /**
     * Return the channel's alarm status as text.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The alarm status label, or `undefined` if the channel is missing.
     */
    getStatusStr = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getStatusStr();
    }

    /**
     * Return the channel's engineering units.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The engineering-unit string, or `undefined` if the channel is missing.
     */
    getUnit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUnit();
    }

    /**
     * Return the channel's access rights as text.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The access-right label, or `undefined` if the channel is missing.
     */
    getAccessRightStr = (channelName: string) => {
        const access = this.getAccessRight(channelName);
        return access === undefined ? undefined : Channel_ACCESS_RIGHTS[access];
    }

    /**
     * Return the upper display limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The upper display limit, or `undefined` if the channel is missing.
     */
    getUpperDisplayLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperDisplayLimit();
    }

    /**
     * Return the lower display limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The lower display limit, or `undefined` if the channel is missing.
     */
    getLowerDisplayLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerDisplayLimit();
    }

    /**
     * Return the upper warning threshold.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The upper warning limit, or `undefined` if the channel is missing.
     */
    getUpperWarningLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperWarningLimit();
    }

    /**
     * Return the lower warning threshold.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The lower warning limit, or `undefined` if the channel is missing.
     */
    getLowerWarningLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerWarningLimit();
    }

    /**
     * Return the upper control limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The upper control limit, or `undefined` if the channel is missing.
     */
    getUpperCtrlLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperCtrlLimit();
    }

    /**
     * Return the lower control limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The lower control limit, or `undefined` if the channel is missing.
     */
    getLowerCtrlLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerCtrlLimit();
    }

    /**
     * Return the upper alarm threshold.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The upper alarm limit, or `undefined` if the channel is missing.
     */
    getUpperAlarmLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperAlarmLimit();
    }

    /**
     * Return the lower alarm threshold.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The lower alarm limit, or `undefined` if the channel is missing.
     */
    getLowerAlarmLimit = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerAlarmLimit();
    }

    /**
     * Return the channel timestamp as an EpicsDate.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The channel timestamp, or `undefined` if the channel is missing.
     */
    getTimeStamp = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getTimeStamp();
    }

    /**
     * Return the channel's numeric display precision.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The display precision, or `undefined` if the channel is missing.
     */
    getPrecision = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getPrecision();
    }

    /**
     * Return the channel's enum choice labels.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The enum labels, or `undefined` if the channel is missing.
     */
    getEnumChoices = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getEnumChoices();
    }

    /**
     * Return the number of enum labels reported by the channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The enum label count, or `undefined` if the channel is missing.
     */
    getNumerOfStringsUsed = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getNumerOfStringsUsed();
    }

    /**
     * Return the set of widget keys associated with the channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The channel's live, mutable widget-key set, or `undefined` if the channel is missing.
     */
    getWidgetKeys = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getWidgetKeys();
    }

    /**
     * Return the name stored by the resolved channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The stored channel name, or `undefined` if the channel is missing.
     */
    getChannelName = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getChannelName();
    }

    /**
     * Return the channel's connection state.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The connection state, or `undefined` if the channel is missing.
     */
    getState = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getState();
    }

    /**
     * Return the channel's server address.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The server address supplied by the channel, or `undefined` if the channel is missing.
     */
    getServerAddr = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getServerAddr();
    }

    /**
     * Report whether the channel is connected.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The channel's connection flag, or `undefined` if the channel is missing.
     */
    isConnected = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.isConnected();
    }

    // CA-only cached properties. Other channel types return undefined.

    /**
     * Return the accumulated DBR data for a CA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The live DBR data cache, or `undefined` if the channel is missing or is not a CA channel.
     */
    getDbrData = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof CaChannel)) {
            return undefined;
        }

        return channel.getDbrData();
    }

    /**
     * Return the native value element count for a CA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The cached element count, or `undefined` if the channel is missing or is not a CA channel.
     */
    getValueCount = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof CaChannel)) {
            return undefined;
        }

        return channel.getValueCount();
    }

    /**
     * Return the native DBR value type for a CA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The cached DBR type, or `undefined` if the channel is missing or is not a CA channel.
     */
    getValueType = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof CaChannel)) {
            return undefined;
        }

        return channel.getValueType();
    }

    // PVA-only cached properties. Other channel types return undefined.
    // subPvRequest is relative to the channel's existing PV request.

    /**
     * Return the cached type description for a PVA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The cached PVA type description, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getPvaType = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaType();
    }

    /**
     * Return the cached data for a PVA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The cached PVA data, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getPvaData = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaData();
    }

    /**
     * Return the field path requested by a PVA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The channel's PV request, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getPvRequest = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvRequest();
    }

    /**
     * Return the value field path relative to a PVA channel's PV request.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The relative value field path, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getValuePvRequest = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getValuePvRequest();
    }

    /**
     * Return a PVA field's type relative to the channel's PV request.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @param subPvRequest Dot-separated path relative to the channel's PV request;
     * defaults to `""` to select the existing request itself.
     * @returns The delegated field type result, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getPvaFieldType = (channelName: string, subPvRequest: string = "") => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaFieldType(subPvRequest);
    }

    /**
     * Return a PVA field's data relative to the channel's PV request.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @param subPvRequest Dot-separated path relative to the channel's PV request;
     * defaults to `""` to select the existing request itself.
     * @returns The delegated field data result, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getPvaFieldData = (channelName: string, subPvRequest: string = "") => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaFieldData(subPvRequest);
    }

    /**
     * Return the normative type reported by a PVA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The channel's normative type, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getNtType = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getNtType();
    }

    /**
     * Return the severity configured for a PVA channel's lower alarm limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The lower alarm severity, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getLowerAlarmSeverity = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getLowerAlarmSeverity();
    }

    /**
     * Return the severity configured for a PVA channel's upper alarm limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The upper alarm severity, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getUpperAlarmSeverity = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getUpperAlarmSeverity();
    }

    /**
     * Return the severity configured for a PVA channel's lower warning limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The lower warning severity, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getLowerWarningSeverity = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getLowerWarningSeverity();
    }

    /**
     * Return the severity configured for a PVA channel's upper warning limit.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The upper warning severity, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getUpperWarningSeverity = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getUpperWarningSeverity();
    }

    /**
     * Return the value-alarm hysteresis for a PVA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The alarm hysteresis, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getHysteresis = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getHysteresis();
    }

    /**
     * Return the timestamp user tag for a PVA channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The timestamp user tag, or `undefined` if the channel is missing or is not a PVA channel.
     */
    getTimeStampUserTag = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getTimeStampUserTag();
    }

    // The display ID is specific to internal channels.

    /**
     * Return the display window ID associated with a local or global channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The channel's display window ID, or `undefined` if the channel is missing or uses an external protocol.
     */
    getDisplayWindowId = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!(channel instanceof LocChannel || channel instanceof GlbChannel)) {
            return undefined;
        }

        return channel.getDisplayWindowId();
    }

    /** Return the raw value, including enum indices and structured PVA values. */
    getValue = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!channel) return undefined;
        return this.getChannelsManager().isSeverityView(channelName, channel) ? channel.getSeverity() : channel.getValue();
    };
}
