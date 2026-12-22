import { CaChannel } from "./CaChannel";
import { LocChannel } from "./LocChannel";
import { GlbChannel } from "./GlbChannel";
import { PvaChannel } from "./PvaChannel";
import { ChannelProtocol, type_global_channel_data, type_local_channel_data, type_LocalChannel_data } from "../../common/Epics";
import { Root } from "../helperWidgets/Root/Root";
import { ChannelPropertyGetters } from "./ChannelPropertyGetters";
import { ChannelCreator } from "./ChannelCreator";
import { Log } from "../../common/Log";
import { BaseWidget } from "../widgets/BaseWidget/BaseWidget";
import { type_dbrData } from "epics-tca";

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
     * Return the underlying value of a local or global channel without display formatting.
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
            const displayWindowClient = this.getRoot().getDisplayWindowClient();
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
        const widget = this.getRoot().getWidgetsManager().getWidget(widgetKey, true);
        if (widget instanceof BaseWidget) {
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

        const widget = this.getRoot().getWidgetsManager().getWidget(widgetKey, true);
        if (widget instanceof BaseWidget) {
            const channelNames = widget.getChannelNames();
            const result: Record<string, type_dbrData | type_local_channel_data | type_global_channel_data | { value: undefined }> = {};
            for (let channelName of channelNames) {
                // find channel, then find value
                const channel = this.getChannel(channelName);
                if (channel !== undefined) {
                    let value = channel.getValue();
                    if (value !== undefined) {
                        result[channelName] = value;
                    }
                }
            }
            try {
                await navigator.clipboard.writeText(JSON.stringify(result, null, 4));
            } catch (e) {
                Log.error("Failed to copy channel values of widget", widgetKey, "to clipboard:", e);
            }
        } else {
            Log.error("Failed to copy channel values: no base widget with key", widgetKey);
        }
    };

    copyAllChannelValues = async () => {
        const result: Record<string, type_dbrData | type_LocalChannel_data> = {};
        for (let channelName of Object.keys(this.getTcaChannels())) {
            try {
                const tcaChannel = this.getTcaChannel(channelName);
                result[channelName] = tcaChannel.getDbrData();
            } catch (e) {
                result[channelName] = { value: undefined };
            }
        }
        try {
            await navigator.clipboard.writeText(JSON.stringify(result, null, 4));
        } catch (e) {
            Log.error(e);
        }
    };

    copyAllChannelNames = async () => {
        try {
            await navigator.clipboard.writeText(JSON.stringify(Object.keys(this.getTcaChannels()), null, 4));
        } catch (e) {
            Log.error(e);
        }
    };
}

