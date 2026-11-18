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

/**
 * Part of g_widgets1
 */
export class ChannelsManager {
    /**
     * All channels in this display window, one object per channel.
     *
     * Key: normalized channel name, i.e. protocol prefix plus bare name, with no
     * initial value or enum choices (e.g. `ca://ABC`, `loc://ABC`).
     * Value: the channel object shared by every widget that uses that channel.
     *
     * Access it through {@link getRegistry} or {@link getChannel}.
     */
    private _registry: Map<string, CaChannel | PvaChannel | LocChannel | GlbChannel> = new Map();

    constructor() { }

    /**
     * Get or create the channel object for a channel name written in a widget.
     *
     * 1. Apply the Canvas macros to `channelName` and trim it.
     * 2. Find the protocol with {@link getProtocol}.
     * 3. Hand off to {@link createCaChannel}, {@link createPvaChannel},
     *    {@link createLocChannel} or {@link createGlbChannel}. Each one validates
     *    the name, then returns the existing channel from the registry if there is
     *    one, or creates a new channel with `widgetKey` attached.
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
            // if there is already such a channel
            const channel = this.getChannel("ca://" + channelName);
            if (channel !== undefined) {
                return channel;
            }
            return new CaChannel(channelName, widgetKey);
        } else {
            return undefined;
        }
    }

    createPvaChannel = (channelName: string, widgetKey: string) => {
        // verify if channel name is legitimate
        channelName = channelName.replaceAll("pva://", "");
        if (verifyChannelName(channelName)) {
            // if there is already such a channel
            const channel = this.getChannel("pva://" + channelName);
            if (channel !== undefined) {
                return channel;
            }
            return new PvaChannel(channelName, widgetKey);
        } else {
            return undefined;
        }
    }

    createLocChannel = (channelName: string, widgetKey: string) => {
        // parse and verify channel name
        const channelInfo = parseIaChannelName(channelName);
        if (channelInfo === undefined || channelInfo.channelProtocol !== ChannelProtocol.LOC) {
            return undefined;
        } else {
            // if there is already such a channel
            const channel = this.getChannel("loc://" + channelInfo.channelName);
            if (channel !== undefined) {
                return channel;
            }
            return new LocChannel(channelInfo, widgetKey);
        }
    }

    createGlbChannel = (channelName: string, widgetKey: string) => {
        // parse and verify channel name
        const channelInfo = parseIaChannelName(channelName);
        if (channelInfo === undefined || channelInfo.channelProtocol !== ChannelProtocol.GLB) {
            return undefined;
        } else {
            // if there is already such a channel
            const channel = this.getChannel("glb://" + channelInfo.channelName);
            if (channel !== undefined) {
                return channel;
            }
            return new LocChannel(channelInfo, widgetKey);
        }
    }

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
     * Get the registry of all channels in this display window.
     *
     * The registry maps each normalized channel name to its channel object. A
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
    getRegistry = (): Map<string, CaChannel | PvaChannel | LocChannel | GlbChannel> => {
        return this._registry;
    }

    /**
     * Look up an existing channel in the registry. Never creates a channel.
     *
     * The name must already be normalized (see {@link getRegistry}): protocol
     * prefix plus bare name, e.g. `ca://ABC` or `loc://ABC`. The name is used
     * as-is, so `ABC` or `loc://ABC = 3` will not match.
     *
     * @param channelName normalized channel name
     * @returns the channel, or `undefined` if it is not in the registry
     */
    getChannel = (channelName: string): CaChannel | PvaChannel | LocChannel | GlbChannel | undefined => {
        return this.getRegistry().get(channelName);
    }
    
}

