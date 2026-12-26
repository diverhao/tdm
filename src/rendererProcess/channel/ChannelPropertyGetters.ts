import type { ChannelsManager } from "./ChannelsManager";
import { Channel_ACCESS_RIGHTS } from "../../common/Epics";
import { CaChannel } from "./CaChannel";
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

    /** The channel, unless the name stands for its severity: this is a plain number, without the unit or the labels of the PV. */
    private findValueChannel = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        return channel && this.getChannelsManager().isSeverityView(channelName, channel) ? undefined : channel;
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
     * Return the channel's engineering units.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The engineering-unit string, or `undefined` if the channel is missing or the name is a `.SEVR` one.
     */
    getUnit = (channelName: string) => {
        const channel = this.findValueChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUnit();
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
     * @returns The display precision, or `undefined` if the channel is missing or the name is a `.SEVR` one.
     */
    getPrecision = (channelName: string) => {
        const channel = this.findValueChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getPrecision();
    }

    /**
     * Return the channel's enum choice labels.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The enum labels, or `undefined` if the channel is missing or the name is a `.SEVR` one.
     */
    getEnumChoices = (channelName: string) => {
        const channel = this.findValueChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getEnumChoices();
    }

    /**
     * Return the number of enum labels reported by the channel.
     *
     * @param channelName Normalized name used for the channel lookup.
     * @returns The enum label count, or `undefined` if the channel is missing or the name is a `.SEVR` one.
     */
    getNumerOfStringsUsed = (channelName: string) => {
        const channel = this.findValueChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getNumerOfStringsUsed();
    }

    // CA-only cached properties. Other channel types return undefined.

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

    /** Return the raw value, including enum indices and structured PVA values. */
    getValue = (channelName: string) => {
        const channel = this.getChannelsManager().findChannel(channelName);
        if (!channel) return undefined;
        return this.getChannelsManager().isSeverityView(channelName, channel) ? channel.getSeverity() : channel.getValue();
    };
}
