import {
    ChannelProtocol,
    Channel_ACCESS_RIGHTS,
    Channel_DBR_TYPE,
    type_dbrData,
    CA_ALARM_STATUS,
    CA_ALARM_SEVRITY,
} from "../../common/Epics";
import { ChannelState } from "../global/GlobalVariables";
import { Log } from "../../common/Log";
import { EpicsDate } from "../../common/EpicsDate";
import type { type_dbr_value, type_IaValue } from "../../common/Epics";
import type { ChannelsManager } from "./ChannelsManager";
import { parseCaInput } from "./parseCaInput";
import { WRITE_ANSWER_TIMEOUT } from "./ReadWriteIos";
import type { type_inputOptions } from "./type_inputOptions";
import { WaitingSamples } from "./WaitingSamples";

type LimitField = `${"upper" | "lower"}_${"display" | "ctrl" | "alarm"}_limit`;

/** The renderer's CA state and DBR cache, shared by widgets in one display. */
export class CaChannel {
    readonly protocol = ChannelProtocol.CA;
    private readonly _channelName: string = "";
    private _state: ChannelState = ChannelState.NOT_CONNECTED;

    // meta data
    private _valueCount: number = 0;
    private _valueType: Channel_DBR_TYPE = Channel_DBR_TYPE.NOT_AVAILABLE;
    private _serverAddr: string = "";
    private _accessRight: Channel_ACCESS_RIGHTS = Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
    // not read yet, or the server was away: it may come back with other limits, units and labels
    private _needsMetadata: boolean = true;
    // it is still the one from before the server was away
    private _hasOldMetadata: boolean = false;
    // a monitor sample arrived since the channel was connected
    private _hasMonitorData: boolean = false;

    /** The first samples after a reconnection, until the metadata is read. */
    readonly waitingSamples = new WaitingSamples();

    private _widgetKeys: Set<string> = new Set();
    // the ChannelsManager that created this channel and keeps it in its channels
    private _channelsManager: ChannelsManager;

    // Common fields in a DBR data
    // there are many other fields depending on the value's type
    private _dbrData: type_dbrData = {
        value: 0,
        status: CA_ALARM_STATUS.UDF,
        severity: CA_ALARM_SEVRITY.INVALID,
        secondsSinceEpoch: 0,
        nanoSeconds: 0,
    };


    /**
     * Create a renderer-side representation of a Channel Access channel.
     *
     * The name is assumed to have already been expanded and validated. Accepted
     * forms include `ABC:DEF`, `ABC:DEF.RVAL`, and the corresponding `ca://`
     * forms.
     *
     * @param channelName Fully expanded CA channel name.
     */
    constructor(channelName: string, widgetKey: string, channelsManager: ChannelsManager) {
        this._channelName = channelName;
        this._widgetKeys.add(widgetKey);
        this._channelsManager = channelsManager;
    }


    // --------------------- GET, PUT, and MONITOR operations ---------------------

    /** A zero timeout keeps the request pending until a reply or channel release. */
    get = (ioTimeout: number = 1) => {
        return this._channelsManager.request<type_dbrData>(this, ioTimeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("ca-get", { channelName: this.getChannelName(), ioTimeout, ioId });
        });
    };

    getMeta = (ioTimeout: number = 0) => {
        return this._channelsManager.request<boolean>(this, ioTimeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("ca-get-meta", { channelName: this.getChannelName(), ioTimeout, ioId });
        });
    };

    monitor = () => {
        this._channelsManager.getIpc().sendFromRendererProcess("ca-monitor", { channelName: this.getChannelName() });
    };

    /** The sample was checked before. Metadata that it does not have keeps its value. */
    handleGetResult = (newDbrData: type_dbrData) => {
        this._dbrData = { ...this._dbrData, ...newDbrData };
        this.setState(ChannelState.CONNECTED);
    };

    handleMonitorResult = (newDbrData: type_dbrData) => {
        this._hasMonitorData = true;
        this.handleGetResult(newDbrData);
    };

    handleGetMetaResult = (newDbrGrData: type_dbrData, serverAddr: string, dataType: Channel_DBR_TYPE, dataCount: number, accessRight: Channel_ACCESS_RIGHTS) => {
        const { value, status, severity, secondsSinceEpoch, nanoSeconds } = this._dbrData;
        // The reply has all metadata of the channel, so nothing old is kept. A monitor sample is newer than
        // the value in the reply.
        this._dbrData = this._hasMonitorData
            ? { ...newDbrGrData, value, status, severity, secondsSinceEpoch, nanoSeconds }
            : { secondsSinceEpoch, nanoSeconds, ...newDbrGrData };
        this._serverAddr = serverAddr;
        this._valueCount = dataCount;
        this._valueType = dataType;
        this.setAccessRight(accessRight);
        this._needsMetadata = false;
        this._hasOldMetadata = false;
        this.setState(ChannelState.CONNECTED);
    };

    /** The metadata stays until it is read again, so that nothing flickers. */
    handleDisconnected = () => {
        this._hasOldMetadata ||= !this._needsMetadata;
        this._needsMetadata = true;
        this.waitingSamples.clear();
        this._hasMonitorData = false;
        this.setState(ChannelState.NOT_CONNECTED);
    };

    needsMetadata = () => this._needsMetadata;

    /** The server was away, and its metadata has not been read again. New samples have to wait for it. */
    hasOldMetadata = () => this._hasOldMetadata;

    /** Until then the value comes from the metadata reply, which has no time stamp. */
    hasMonitorData = () => this._hasMonitorData;

    /**
     * Write the value that an operator chose, or nothing if it does not fit the channel.
     *
     * For an enum channel a number is the index of a state, while a text is looked up in the labels first.
     */
    put = async (input: type_IaValue, options: type_inputOptions = {}): Promise<boolean> => {
        try {
            const value = this.parseInput(input, options);
            return await this._channelsManager.request<boolean>(this, WRITE_ANSWER_TIMEOUT, (ipc, ioId) => {
                ipc.sendFromRendererProcess("ca-put", {
                    channelName: this.getChannelName(), ioId, dbrData: { value }, stateName: typeof value === "number" ? this.getEnumChoices()[value] : undefined, ...options.bitChange,
                });
            }) ?? false;
        } catch (error) {
            Log.error("Nothing was written to", this.getChannelName(), String(error));
            return false;
        }
    };

    /** @throws when the input does not fit the channel */
    parseInput = (input: type_IaValue, options: type_inputOptions = {}): type_dbr_value => {
        // Reject writes until the channel has completed its initial connection.
        if (!this.isConnected()) {
            throw new Error("the PV is not connected");
        }
        // a single read can be answered before the first metadata
        if (this._needsMetadata) {
            throw new Error("the type of the PV is not known yet");
        }
        return parseCaInput(input, { type: this.getValueType(), count: this.getValueCount(), labels: this.getUsedLabels(), unit: this.getUnit(), ...options });
    };

    destroy = (widgetKey: string) => {
        if (this._channelsManager.release(this, widgetKey)) {
            this._channelsManager.getIpc().sendFromRendererProcess("destroy-ca-channel", { channelName: this.getChannelName() });
        }
    };

    // ----------------------- getters ------------------------

    // Display metadata comes from DBR_CTRL data, the value from monitored DBR_TIME data. These getters read only the renderer-side cache.


    /**
     * Return the cached value in the form expected by display widgets.
     *
     * In editing mode, or while the channel is disconnected, the channel name is
     * returned. For an enum channel, the numeric value is converted to its label
     * when a matching choice exists unless `raw` is `true`. No network operation
     * is performed.
     *
     * @param raw Return the numeric enum index instead of its label.
     * @returns The channel name, cached scalar or array value, or `undefined` when
     * the connected channel has no cached value.
     */
    getValueForDisplay = (raw: boolean = false): string | number | number[] | string[] | undefined => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return this.getChannelName();
        }
        if (!this.isConnected()) {
            return this.getChannelName();
        }


        const { value, strings, number_of_string_used = Infinity } = this.getDbrData();

        // Convert a cached enum index to its display label when requested.
        // An IOC always sends 16 labels, the unused ones are empty.
        if (raw === false && typeof value === "number" && strings !== undefined && value < number_of_string_used) {
            return strings[value] ?? value;
        }
        return value;
    };


    /**
     * Return the cached Channel Access alarm severity.
     *
     * Editing mode always returns {@link CA_ALARM_SEVRITY.NO_ALARM}. Cached values
     * `0`, `1`, and `2` map to `NO_ALARM`, `MINOR`, and `MAJOR`; every other or
     * missing value and a disconnected channel map to `INVALID`.
     *
     * @returns Normalized CA alarm severity.
     */
    getSeverity = (): CA_ALARM_SEVRITY => {
        // Editing mode suppresses runtime alarm styling.
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return CA_ALARM_SEVRITY.NO_ALARM;
        }

        if (!this.isConnected()) {
            return CA_ALARM_SEVRITY.INVALID;
        }

        const severityNum = this.getDbrData()["severity"];
        if (severityNum === 0) {
            return CA_ALARM_SEVRITY.NO_ALARM;
        } else if (severityNum === 1) {
            return CA_ALARM_SEVRITY.MINOR;
        } else if (severityNum === 2) {
            return CA_ALARM_SEVRITY.MAJOR;
        } else {
            return CA_ALARM_SEVRITY.INVALID;
        }
    }

    getSeverityStr = () => {
        const severityNum = this.getSeverity();
        return CA_ALARM_SEVRITY[severityNum];
    }

    /**
     * Return the cached Channel Access alarm status.
     *
     * Editing mode returns {@link CA_ALARM_STATUS.NO_ALARM}; an unavailable cached
     * status returns {@link CA_ALARM_STATUS.UDF}.
     *
     * @returns Current normalized CA alarm status.
     */
    getStatus = (): CA_ALARM_STATUS => {
        // Editing mode suppresses runtime alarm styling.
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return CA_ALARM_STATUS.NO_ALARM;
        }
        return this.getDbrData()["status"] ?? CA_ALARM_STATUS.UDF;
    };


    getStatusStr = () => {
        const alarmStatusNum = this.getStatus();
        return CA_ALARM_STATUS[alarmStatusNum];
    }

    /**
     * Return the channel's cached engineering unit.
     *
     * @returns The engineering-unit string, or an empty string in editing mode or
     * when the metadata is unavailable.
     */
    getUnit = (): string => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return "";
        }
        return this.getDbrData()["units"] ?? "";
    };


    /**
     * Return the effective Channel Access permission for this display window.
     *
     * Outside operating mode, the result is `NOT_AVAILABLE`. When the selected
     * profile disables PUT operations, the result is restricted to `READ_ONLY`;
     * otherwise the cached server-provided access right is returned.
     *
     * @returns Effective channel access right.
     */
    getAccessRight = (): Channel_ACCESS_RIGHTS => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        }

        // Apply the selected profile's PUT restriction to the cached access right.
        const allowPutByProfile = this._channelsManager.getRoot().getDisplayWindowClient().allowPut();
        if (allowPutByProfile === false) {
            return Channel_ACCESS_RIGHTS.READ_ONLY;
        }

        return this._accessRight;
    };

    getAccessRightStr = () => {
        const right = this.getAccessRight();
        return Channel_ACCESS_RIGHTS[right];
    }

    private getLimit = (field: LimitField): number | undefined => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        const limit = this.getDbrData()[field];
        return Number.isFinite(limit) ? limit : undefined;
    };

    /**
     * Return the cached upper display limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getUpperDisplayLimit = (): number | undefined => {
        return this.getLimit("upper_display_limit");
    };

    /**
     * Return the cached lower display limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getLowerDisplayLimit = (): number | undefined => {
        return this.getLimit("lower_display_limit");
    };

    /**
     * Return the cached upper control limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getUpperCtrlLimit = (): number | undefined => {
        return this.getLimit("upper_ctrl_limit");
    };

    /**
     * Return the cached lower control limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getLowerCtrlLimit = (): number | undefined => {
        return this.getLimit("lower_ctrl_limit");
    };

    /**
     * Return the cached upper alarm limit.
     *
     * @returns Cached limit, `NaN` if the record does not define it, `0` while editing, or `undefined` when unavailable.
     */
    getUpperAlarmLimit = (): number | undefined => {
        return Number.isNaN(this.getDbrData().upper_alarm_limit) ? NaN : this.getLimit("upper_alarm_limit");
    };

    /**
     * Return the cached lower alarm limit.
     *
     * @returns Cached limit, `NaN` if the record does not define it, `0` while editing, or `undefined` when unavailable.
     */
    getLowerAlarmLimit = (): number | undefined => {
        return Number.isNaN(this.getDbrData().lower_alarm_limit) ? NaN : this.getLimit("lower_alarm_limit");
    };

    /**
     * Return the cached Channel Access timestamp as an {@link EpicsDate}.
     *
     * `secondsSinceEpoch` is measured from the EPICS epoch and `nanoSeconds` is
     * converted to milliseconds. Editing mode and unavailable timestamp fields
     * return the EPICS epoch.
     *
     * @returns Cached timestamp, or the EPICS epoch when unavailable.
     */
    getTimeStamp = (): EpicsDate => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return EpicsDate.fromEpicsTimeMs(0);
        }

        const secondsSinceEpoch = this.getDbrData()["secondsSinceEpoch"];
        const nanoseconds = this.getDbrData()["nanoSeconds"];
        if (secondsSinceEpoch === undefined || nanoseconds === undefined) {
            return EpicsDate.fromEpicsTimeMs(0);
        }
        const msSince1990UTC = 1000 * secondsSinceEpoch + nanoseconds * 1e-6;
        return EpicsDate.fromEpicsTimeMs(msSince1990UTC);
    };

    /**
     * Return the cached display precision.
     *
     * @returns Cached precision, or `undefined` while editing and for the types that have none, such as DBR_LONG.
     */
    getPrecision = (): number | undefined => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return undefined;
        }
        const precision = this.getDbrData()["precision"];
        if (precision === undefined) {
            return undefined;
        }
        // a negative PREC counts as 0, it may also arrive as an unsigned 16-bit number
        return precision > 32767 ? 0 : Math.max(precision, 0);
    };

    /**
     * Return the cached labels for an enum channel.
     *
     * @returns The DBR `strings` array, or an empty array in editing mode or when
     * enum metadata is unavailable.
     */
    getEnumChoices = (): string[] => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return [];
        }
        return this.getDbrData()["strings"] ?? [];
    };

    /**
     * Return the number of enum labels reported by the channel.
     *
     * @returns The cached `number_of_string_used` value, or `0` in editing mode or
     * when enum metadata is unavailable.
     */
    getNumerOfStringsUsed = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["number_of_string_used"] ?? 0;
    };

    /** The labels that the IOC uses. The empty rest must not match any input. */
    private getUsedLabels = (): string[] => {
        const { strings = [], number_of_string_used } = this.getDbrData();
        return strings.slice(0, number_of_string_used);
    };

    /**
     * Return the widget keys currently associated with this channel.
     *
     * The returned set is the live internal collection; mutations affect channel
     * ownership directly.
     *
     * @returns Mutable set of subscribing widget keys.
     */
    getWidgetKeys = (): Set<string> => {
        return this._widgetKeys;
    };

    getValue = () => this.getDbrData().value;

    /**
     * Return the channel's accumulated DBR data.
     *
     * The returned object is the live cache rather than a defensive copy.
     *
     * @returns Mutable cached DBR data object.
     */
    getDbrData = (): type_dbrData => {
        return this._dbrData;
    };

    getChannelName = (): string => {
        return this._channelName;
    };

    getState = (): ChannelState => {
        return this._state;
    };

    getValueCount = (): number => {
        return this._valueCount;
    };

    getValueType = (): Channel_DBR_TYPE => {
        return this._valueType;
    };

    getServerAddr = (): string => {
        return this._serverAddr;
    };

    isConnected = () => {
        return this.getState() === ChannelState.CONNECTED;
    }

    // ----------------------- setters and mutators ------------------------

    setState = (newState: ChannelState): void => {
        this._state = newState;
    };

    setAccessRight = (newAccessRight: Channel_ACCESS_RIGHTS): void => {
        this._accessRight = newAccessRight;
    };

    addWidgetKey = (widgetKey: string) => {
        this._widgetKeys.add(widgetKey);
    };
}
