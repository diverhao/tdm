import { parseIaChannelName, verifyChannelName } from "../../common/Epics";
import { g_widgets1 } from "../global/GlobalVariables";
import { Canvas } from "../helperWidgets/Canvas/Canvas";
import { BaseWidget } from "../widgets/BaseWidget/BaseWidget";
import { CaChannel } from "./CaChannel";
import { IaChannel } from "./IaChannel";
import { LocChannel } from "./LocChannel";
import { GlbChannel } from "./GlbChannel";
import { PvaChannel } from "./PvaChannel";
import { ChannelProtocol } from "../../common/Epics";
import { Root } from "../helperWidgets/Root/Root";

/**
 * Part of g_widgets1
 * 
 * a channel must affliate to a widget
 */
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
    private _channels: Map<string, CaChannel | PvaChannel | LocChannel | GlbChannel> = new Map();



    private readonly _root: Root;

    constructor(root: Root) {
        this._root = root;
    }

    /**
     * Get or create the channel object for a channel name written in a widget.
     * 
     * A channel can only be created via a widget.
     *
     * 1. Apply the Canvas macros to `channelName` and trim it.
     * 2. Find the protocol with {@link getProtocol}.
     * 3. Hand off to {@link createCaChannel}, {@link createPvaChannel},
     *    {@link createLocChannel} or {@link createGlbChannel}. Each one validates
     *    the name, then returns the existing channel if there is one, or creates a new channel with `widgetKey` attached.
     *
     * This only creates the channel object in this renderer. Nothing is sent to
     * the main process and no connection is made until the channel's `getMeta()`,
     * `get()` or `monitor()` is called.
     *
     * @param channelName channel name as written in the widget, before macro
     * expansion, e.g. `ABC`, `pva://ABC`, `loc://${SYS}:ABC = 3`
     * @param widgetKey key of the widget that uses this channel
     * @returns the channel, or `undefined` if the name is invalid or the Canvas
     * widget is not found
     */
    createChannel = (channelName: string, widgetKey: string): CaChannel | PvaChannel | IaChannel | undefined => {
        // apply macros
        const canvas = g_widgets1.getWidget("Canvas");
        if (!(canvas instanceof Canvas)) {
            return undefined;
        }
        const macros = canvas.getAllMacros();
        channelName = macros.apply(channelName).trimStart().trimEnd(); // macros applied

        // determine protocol
        const protocol = this.getProtocol(channelName)


        // create different channel objects
        if (protocol === ChannelProtocol.CA) {
            return this.createCaChannel(channelName, widgetKey);
        } else if (protocol === ChannelProtocol.PVA) {
            return this.createPvaChannel(channelName, widgetKey);
        } else if (protocol === ChannelProtocol.LOC) {
            return this.createLocChannel(channelName, widgetKey);
        } else if (protocol === ChannelProtocol.GLB) {
            return this.createGlbChannel(channelName, widgetKey);
        } else {
            return undefined;
        }
    };

    createCaChannel = (channelName: string, widgetKey: string) => {
        // verify if channel name is legitimate
        channelName = channelName.replaceAll("ca://", "");
        if (verifyChannelName(channelName)) {
            // if there is already such a channel, add this widgetKey
            let channel = this.getChannel("ca://" + channelName);
            if (channel !== undefined) {
                channel.addWidgetKey(widgetKey)
                return channel;
            }
            channel = new CaChannel(channelName, widgetKey, this)
            this.getChannels().set(channelName, channel);
            return channel;
        } else {
            return undefined;
        }
    }

    createPvaChannel = (channelName: string, widgetKey: string) => {
        // verify if channel name is legitimate
        channelName = channelName.replaceAll("pva://", "");
        if (verifyChannelName(channelName)) {
            // if there is already such a channel
            let channel = this.getChannel("pva://" + channelName);
            if (channel !== undefined) {
                channel.addWidgetKey(widgetKey)
                return channel;
            }
            channel = new PvaChannel(channelName, widgetKey, this)
            this.getChannels().set(channelName, channel);
            return channel;
        } else {
            return undefined;
        }
    }

    createLocChannel = (channelName: string, widgetKey: string) => {
        // parse and verify channel name
        const channelInfo = parseIaChannelName(channelName);
        if (channelInfo === undefined || channelInfo.channelProtocol !== ChannelProtocol.LOC) {
            return undefined;
        }
        // normalized name, e.g. loc://ABC (see getChannels)
        const normalizedChannelName = "loc://" + channelInfo.channelName;
        // if there is already such a channel
        let channel = this.getChannel(normalizedChannelName);
        if (channel !== undefined) {
            channel.addWidgetKey(widgetKey)
            return channel;
        }
        channel = new LocChannel(channelInfo, widgetKey, this);
        this.getChannels().set(normalizedChannelName, channel);
        return channel;
    }

    createGlbChannel = (channelName: string, widgetKey: string) => {
        // parse and verify channel name
        const channelInfo = parseIaChannelName(channelName);
        if (channelInfo === undefined || channelInfo.channelProtocol !== ChannelProtocol.GLB) {
            return undefined;
        }
        // normalized name, e.g. glb://ABC (see getChannels)
        const normalizedChannelName = "glb://" + channelInfo.channelName;
        // if there is already such a channel
        let channel = this.getChannel(normalizedChannelName);
        if (channel !== undefined) {
            channel.addWidgetKey(widgetKey)
            return channel;
        }
        channel = new GlbChannel(channelInfo, widgetKey, this);
        this.getChannels().set(normalizedChannelName, channel);
        return channel;

    }


    /**
     * Release a widget's use of a channel.
     *
     * (1) Tell the channel that this widget no longer uses it
     *     (`channel.destroy(widgetKey)`). If it was the channel's last widget,
     *     the channel disconnects and asks the main process to release it.
     * (2) Remove the channel from this manager's channels.
     *
     * A channel that does not exist is skipped quietly.
     *
     * Creating and destroying a channel must always be started by a widget.
     *
     * @param channelName normalized channel name (see {@link getChannels}),
     * e.g. `ca://ABC` or `loc://ABC`. It is used as-is; there is no name check.
     * @param widgetKey key of the widget that no longer uses the channel
     */
    destroyChannel = (channelName: string, widgetKey: string) => {
        let channel = this.getChannel(channelName);

        if (channel !== undefined) {
            // unbind the widget and notify the main process to destroy the channel if no widget is bound to this channel
            channel.destroy(widgetKey);
            if (channel.getWidgetKeys().size === 0) {
                this.getChannels().delete(channelName);
            }
        }
    };



    // ------------- getters ----------------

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
    getProtocol = (channelName: string) => {

        channelName = channelName.trimEnd().trimStart();

        if (channelName.startsWith("ca://")) {
            return ChannelProtocol.CA;
        } else if (channelName.startsWith("pva://")) {
            return ChannelProtocol.PVA;
        } else if (channelName.startsWith("glb://")) {
            return ChannelProtocol.GLB;
        } else if (channelName.startsWith("loc://")) {
            return ChannelProtocol.LOC;
        } else {
            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
            const defaultProtocol = displayWindowClient.getProfileEntry("EPICS Custom Environment", "Default Protocol");
            if (defaultProtocol === "CA") {
                return ChannelProtocol.CA;
            } else if (defaultProtocol === "PVA") {
                return ChannelProtocol.PVA;
            } else {
                // fallback to CA
                return ChannelProtocol.CA;
            }
        }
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
    getChannels = (): Map<string, CaChannel | PvaChannel | LocChannel | GlbChannel> => {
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
    getChannel = (channelName: string): CaChannel | PvaChannel | LocChannel | GlbChannel | undefined => {
        return this.getChannels().get(channelName);
    }

    getAccessRight = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getAccessRight();
    }

    // Cached channel properties use normalized names, just like getChannel.
    // Missing channels return undefined; all other values come from the channel.

    /** Pass raw=true to display an enum's numeric index instead of its label. */
    getValueForDisplay = (channelName: string, raw: boolean = false) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getValueForDisplay(raw);
    }

    getSeverity = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getSeverity();
    }

    getSeverityStr = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getSeverityStr();
    }

    getStatus = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getStatus();
    }

    getStatusStr = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getStatusStr();
    }

    getUnit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUnit();
    }

    getAccessRightStr = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getAccessRightStr();
    }

    getUpperDisplayLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperDisplayLimit();
    }

    getLowerDisplayLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerDisplayLimit();
    }

    getUpperWarningLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperWarningLimit();
    }

    getLowerWarningLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerWarningLimit();
    }

    getUpperCtrlLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperCtrlLimit();
    }

    getLowerCtrlLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerCtrlLimit();
    }

    getUpperAlarmLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getUpperAlarmLimit();
    }

    getLowerAlarmLimit = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getLowerAlarmLimit();
    }

    getTimeStamp = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getTimeStamp();
    }

    getPrecision = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getPrecision();
    }

    getEnumChoices = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getEnumChoices();
    }

    getNumerOfStringsUsed = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getNumerOfStringsUsed();
    }

    getWidgetKeys = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getWidgetKeys();
    }

    getChannelsManager = (channelName: string): ChannelsManager | undefined => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getChannelsManager();
    }

    getChannelName = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getChannelName();
    }

    getState = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getState();
    }

    getServerAddr = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.getServerAddr();
    }

    isConnected = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (channel === undefined) {
            return undefined;
        }

        return channel.isConnected();
    }

    // CA-only cached properties. Other channel types return undefined.

    getDbrData = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof CaChannel)) {
            return undefined;
        }

        return channel.getDbrData();
    }

    getValueCount = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof CaChannel)) {
            return undefined;
        }

        return channel.getValueCount();
    }

    getValueType = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof CaChannel)) {
            return undefined;
        }

        return channel.getValueType();
    }

    // PVA-only cached properties. Other channel types return undefined.
    // subPvRequest is relative to the channel's existing PV request.

    getPvaType = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaType();
    }

    getPvaData = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaData();
    }

    getPvRequest = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvRequest();
    }

    getValuePvRequest = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getValuePvRequest();
    }

    getPvaFieldType = (channelName: string, subPvRequest: string = "") => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaFieldType(subPvRequest);
    }

    getPvaFieldData = (channelName: string, subPvRequest: string = "") => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getPvaFieldData(subPvRequest);
    }

    getNtType = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getNtType();
    }

    getLowerAlarmSeverity = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getLowerAlarmSeverity();
    }

    getUpperAlarmSeverity = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getUpperAlarmSeverity();
    }

    getLowerWarningSeverity = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getLowerWarningSeverity();
    }

    getUpperWarningSeverity = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getUpperWarningSeverity();
    }

    getHysteresis = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getHysteresis();
    }

    getTimeStampUserTag = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof PvaChannel)) {
            return undefined;
        }

        return channel.getTimeStampUserTag();
    }

    // LOC/GLB-only cached properties, inherited from IaChannel.
    // CA and PVA channels return undefined.

    getDisplayWindowId = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof IaChannel)) {
            return undefined;
        }

        return channel.getDisplayWindowId();
    }

    getValue = (channelName: string) => {
        const channel = this.getChannel(channelName);
        if (!(channel instanceof IaChannel)) {
            return undefined;
        }

        return channel.getValue();
    }

}

