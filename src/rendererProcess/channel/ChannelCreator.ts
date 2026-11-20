import { ChannelProtocol, parseIaChannelName, verifyChannelName } from "../../common/Epics";
import { g_widgets1 } from "../global/GlobalVariables";
import { Canvas } from "../helperWidgets/Canvas/Canvas";
import { CaChannel } from "./CaChannel";
import type { ChannelsManager } from "./ChannelsManager";
import { GlbChannel } from "./GlbChannel";
import type { IaChannel } from "./IaChannel";
import { LocChannel } from "./LocChannel";
import { PvaChannel } from "./PvaChannel";

/**
 * Creates and releases renderer channels on behalf of widgets.
 *
 * Applies Canvas macros, selects the channel protocol, and delegates channel
 * storage and lookup to the associated {@link ChannelsManager}. Reused channels
 * track each widget that uses them so they can be released after their last user.
 */
export class ChannelCreator {
    private readonly _channelsManager: ChannelsManager;

    /**
     * Creates a channel factory associated with a channel manager.
     *
     * @param channelsManager Manager used for protocol selection and channel storage.
     */
    constructor(channelsManager: ChannelsManager) {
        this._channelsManager = channelsManager;
    }


    /**
     * Gets or creates a channel for a widget and registers the widget as a user.
     *
     * Expands Canvas macros and trims the name before selecting the protocol with
     * {@link ChannelsManager.getProtocol}. The corresponding creation method
     * validates the name and either reuses a matching channel or stores a new one.
     *
     * @param channelName Name as written in the widget, before macro expansion,
     * e.g. `ABC`, `pva://ABC`, or `loc://${SYS}:ABC = 3`.
     * @param widgetKey Key of the widget that uses the channel.
     * @returns The channel, or `undefined` if the Canvas is unavailable, the name
     * is invalid, or the selected protocol is unsupported.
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
        const protocol = this.getChannelsManager().getProtocol(channelName)


        // create different channel objects
        if (protocol === ChannelProtocol.CA) {
            return this._createCaChannel(channelName, widgetKey);
        } else if (protocol === ChannelProtocol.PVA) {
            return this._createPvaChannel(channelName, widgetKey);
        } else if (protocol === ChannelProtocol.LOC) {
            return this._createLocChannel(channelName, widgetKey);
        } else if (protocol === ChannelProtocol.GLB) {
            return this._createGlbChannel(channelName, widgetKey);
        } else {
            return undefined;
        }
    };

    /**
     * Gets or creates a Channel Access channel and attaches the widget.
     *
     * Removes `ca://` occurrences before validating the name. Looks up an existing
     * channel using the protocol-prefixed name and stores new channels under the
     * stripped name.
     *
     * @param channelName Macro-expanded, trimmed name, optionally prefixed with `ca://`.
     * @param widgetKey Key of the widget that uses the channel.
     * @returns The existing or newly created channel, or `undefined` for an invalid name.
     */
    private _createCaChannel = (channelName: string, widgetKey: string) => {
        // verify if channel name is legitimate
        channelName = channelName.replaceAll("ca://", "");
        if (verifyChannelName(channelName)) {
            // if there is already such a channel, add this widgetKey
            let channel = this.getChannelsManager().getChannel("ca://" + channelName);
            if (channel !== undefined) {
                channel.addWidgetKey(widgetKey)
                return channel;
            }
            channel = new CaChannel(channelName, widgetKey, this.getChannelsManager())
            this.getChannelsManager().getChannels().set(channelName, channel);
            return channel;
        } else {
            return undefined;
        }
    }

    /**
     * Gets or creates a PV Access channel and attaches the widget.
     *
     * Removes `pva://` occurrences before validating the name. Looks up an existing
     * channel using the protocol-prefixed name and stores new channels under the
     * stripped name.
     *
     * @param channelName Macro-expanded, trimmed name, optionally prefixed with `pva://`.
     * @param widgetKey Key of the widget that uses the channel.
     * @returns The existing or newly created channel, or `undefined` for an invalid name.
     */
    private _createPvaChannel = (channelName: string, widgetKey: string) => {
        // verify if channel name is legitimate
        channelName = channelName.replaceAll("pva://", "");
        if (verifyChannelName(channelName)) {
            // if there is already such a channel
            let channel = this.getChannelsManager().getChannel("pva://" + channelName);
            if (channel !== undefined) {
                channel.addWidgetKey(widgetKey)
                return channel;
            }
            channel = new PvaChannel(channelName, widgetKey, this.getChannelsManager())
            this.getChannelsManager().getChannels().set(channelName, channel);
            return channel;
        } else {
            return undefined;
        }
    }

    /**
     * Gets or creates a local channel from a parsed declaration and attaches the widget.
     *
     * Uses `loc://` plus the parsed channel name as the lookup and storage key.
     * Parsed metadata is passed to new channels; existing channels are reused
     * without reapplying the declaration's metadata.
     *
     * @param channelName Macro-expanded, trimmed local channel declaration.
     * @param widgetKey Key of the widget that uses the channel.
     * @returns The channel, or `undefined` if parsing fails or the protocol is not local.
     */
    private _createLocChannel = (channelName: string, widgetKey: string) => {
        // parse and verify channel name
        const channelInfo = parseIaChannelName(channelName);
        if (channelInfo === undefined || channelInfo.channelProtocol !== ChannelProtocol.LOC) {
            return undefined;
        }
        // normalized name, e.g. loc://ABC (see ChannelsManager.getChannels)
        const normalizedChannelName = "loc://" + channelInfo.channelName;
        // if there is already such a channel
        let channel = this.getChannelsManager().getChannel(normalizedChannelName);
        if (channel !== undefined) {
            channel.addWidgetKey(widgetKey)
            return channel;
        }
        channel = new LocChannel(channelInfo, widgetKey, this.getChannelsManager());
        this.getChannelsManager().getChannels().set(normalizedChannelName, channel);
        return channel;
    }

    /**
     * Gets or creates a global channel from a parsed declaration and attaches the widget.
     *
     * Uses `glb://` plus the parsed channel name as the lookup and storage key.
     * Parsed metadata is passed to new channels; existing channels are reused
     * without reapplying the declaration's metadata.
     *
     * @param channelName Macro-expanded, trimmed global channel declaration.
     * @param widgetKey Key of the widget that uses the channel.
     * @returns The channel, or `undefined` if parsing fails or the protocol is not global.
     */
    private _createGlbChannel = (channelName: string, widgetKey: string) => {
        // parse and verify channel name
        const channelInfo = parseIaChannelName(channelName);
        if (channelInfo === undefined || channelInfo.channelProtocol !== ChannelProtocol.GLB) {
            return undefined;
        }
        // normalized name, e.g. glb://ABC (see ChannelsManager.getChannels)
        const normalizedChannelName = "glb://" + channelInfo.channelName;
        // if there is already such a channel
        let channel = this.getChannelsManager().getChannel(normalizedChannelName);
        if (channel !== undefined) {
            channel.addWidgetKey(widgetKey)
            return channel;
        }
        channel = new GlbChannel(channelInfo, widgetKey, this.getChannelsManager());
        this.getChannelsManager().getChannels().set(normalizedChannelName, channel);
        return channel;

    }


    /**
     * Releases a widget's use of a channel and removes unused channels from the manager.
     *
     * Delegates widget removal and connection cleanup to the channel's `destroy`
     * method. Deletes the map entry only when no widget keys remain. Missing
     * channels are ignored.
     *
     * @param channelName Exact key used to store the channel in the manager's map.
     * Used as-is, without macro expansion, normalization, or validation.
     * @param widgetKey Key of the widget that no longer uses the channel.
     */
    destroyChannel = (channelName: string, widgetKey: string) => {
        let channel = this.getChannelsManager().getChannel(channelName);

        if (channel !== undefined) {
            // unbind the widget and notify the main process to destroy the channel if no widget is bound to this channel
            channel.destroy(widgetKey);
            if (channel.getWidgetKeys().size === 0) {
                this.getChannelsManager().getChannels().delete(channelName);
            }
        }
    };
    /**
     * Gets the manager associated with this channel factory.
     *
     * @returns The manager used for protocol selection, channel lookup, and storage.
     */
    getChannelsManager = (): ChannelsManager => {
        return this._channelsManager;
    };
}
