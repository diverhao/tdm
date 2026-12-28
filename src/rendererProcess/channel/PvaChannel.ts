import {
    ChannelProtocol,
    PvaFieldType,
    canPutPvaField,
    pvaFieldType,
    pvaValueRequest,
    Channel_ACCESS_RIGHTS,
    type_IaValue,
    type_pva_value,
    type_pva_value_pv_request,
    PVA_ALARM_SEVRITY,
    PVA_ALARM_STATUS,
} from "../../common/Epics";
import { ChannelState } from "../global/GlobalVariables";
import { mergePvaData } from "../../common/mergePvaData";
import { Log } from "../../common/Log";
import { calcTimeMs, EpicsDate } from "../../common/EpicsDate";
import type { ChannelsManager } from "./ChannelsManager";
import { parseEnumInput } from "./parseEnumInput";
import { isWritablePvaType, parsePvaInput } from "./parsePvaInput";
import { WRITE_ANSWER_TIMEOUT } from "./ReadWriteIos";
import type { type_inputOptions } from "./type_inputOptions";
import { WaitingSamples } from "./WaitingSamples";


// Normative types

// NTScalar :=
// structure
//     scalar_t    value
//     string      descriptor  :opt
//     alarm_t     alarm       :opt
//     time_t      timeStamp   :opt
//     display_t   display     :opt
//     control_t   control     :opt

// NTScalarArray :=
// structure
//     scalar_t[]  value
//     string      descriptor  :opt
//     alarm_t     alarm       :opt
//     time_t      timeStamp   :opt
//     display_t   display     :opt
//     control_t   control     :opt

// NTEnum :=
// structure
//     enum_t      value
//     string      descriptor  :opt
//     alarm_t     alarm       :opt
//     time_t      timeStamp   :opt

// NTTable :=
// structure
//     string[]   labels
//     structure  value
//         {scalar_t[]  colname}0+ // 0 or more scalar array instances, the column values.
//     string     descriptor  : opt
//     alarm_t    alarm       : opt
//     time_t     timeStamp   : opt

// NTNDArray :=
// structure
//     value_t       value
//     codec_t       codec
//     long          compressedSize
//     long          uncompressedSize
//     dimension_t[] dimension
//     int           uniqueId
//     time_t        dataTimeStamp
//     NTAttribute[] attribute
//     string        descriptor  :opt
//     alarm_t       alarm       :opt
//     time_t        timeStamp   :opt
//     display_t     display     :opt


/**
 * In TDM, a PVA channel is identified by  the channel name and the pv request
 * like `pva://ABC/timeStamp` and `pva://ABC` are 2 different channels.
 * This is different from the epics-tca where `ABC` is a PVA channel which may
 * have various pv requests for GET, PUT, and MONITOR.
 *
 * Each PvaChannel in renderer process has a corresponding PvaChannelAgent
 * in main process.
 */
export class PvaChannel {
    readonly protocol = ChannelProtocol.PVA;
    private readonly _channelName: string = "";
    private _state: ChannelState = ChannelState.NOT_CONNECTED;

    private _serverAddr: string = "";
    // not read yet, or the server was away: it may come back with another structure
    private _needsMetadata: boolean = true;
    // it is still the one from before the server was away
    private _hasOldMetadata: boolean = false;

    /** The first samples after a reconnection, until the metadata is read. */
    readonly waitingSamples = new WaitingSamples();

    private _widgetKeys: Set<string> = new Set();
    // the ChannelsManager that created this channel and keeps it in its channels
    private _channelsManager: ChannelsManager;

    // pv access
    private _pvaType: PvaFieldType = {}; // full pva type
    private _pvaData: any = {}; // corresponds to full pva type

    private _pvRequest: string = ""; // absolute pv request path

    // relative path for value field
    // if this channel has value field, then it is "value"
    // if not, it is ""
    // if it is enum_t, it may be "value.index" or "index"
    private _valuePvRequest: type_pva_value_pv_request = "";

    /** The name includes the optional field path, for example ABC/display/precision. */
    constructor(channelName: string, widgetKey: string, channelsManager: ChannelsManager) {
        this._channelName = channelName;
        this._widgetKeys.add(widgetKey);
        this._channelsManager = channelsManager;

        // pv request string
        const channelNameArray = channelName.replace("pva://", "").split("/");
        if (channelNameArray.length === 1) {
            this._pvRequest = "";
        } else {
            this._pvRequest = channelNameArray.slice(1).join(".");
        }
    }

    // --------------------- GET, PUT, and MONITOR operations ---------------------

    /** A zero timeout keeps the request pending until a reply or channel release. */
    get = (ioTimeout: number = 1) => {
        return this._channelsManager.request<type_pva_value>(this, ioTimeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("pva-get", { channelName: this.getChannelName(), ioTimeout, ioId });
        });
    };

    getMeta = (ioTimeout: number = 0) => {
        return this._channelsManager.request<boolean>(this, ioTimeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("pva-get-meta", { channelName: this.getChannelName(), ioTimeout, ioId });
        });
    };

    monitor = () => {
        this._channelsManager.getIpc().sendFromRendererProcess("pva-monitor", { channelName: this.getChannelName() });
    };

    /** Both a reply and a monitor update may hold only a part of the fields. */
    handlePvaGetResult = (pvaData: type_pva_value) => {
        this.setConnected();
        this._pvaData = mergePvaData(this._pvaType, this._pvaData, pvaData);
    };

    handlePvaGetMetaResult = (pvaType: PvaFieldType, serverAddr: string) => {
        this._pvaType = pvaType;
        this._serverAddr = serverAddr;
        this._valuePvRequest = pvaValueRequest(this.getPvaFieldType());
        this._needsMetadata = false;
        this._hasOldMetadata = false;
        this.setConnected();
    };

    /** The server may come back with other fields, and it sends all of them. So the old data is not kept. */
    private setConnected = () => {
        if (this.isConnected()) return;
        this._pvaData = {};
        this.setState(ChannelState.CONNECTED);
    };

    handleDisconnected = () => {
        this._hasOldMetadata ||= !this._needsMetadata;
        this._needsMetadata = true;
        this.waitingSamples.clear();
        this.setState(ChannelState.NOT_CONNECTED);
    };

    needsMetadata = () => this._needsMetadata;

    /** The server was away, and its type has not been read again. New samples have to wait for it. */
    hasOldMetadata = () => this._hasOldMetadata;

    // ---------------------------- PUT ---------------------

    /**
     * Write the value that an operator chose, or nothing if it does not fit the channel.
     *
     * For an enum channel a number is the index of a state, while a text is looked up in the choices first.
     */
    put = async (input: type_IaValue, options: type_inputOptions = {}): Promise<boolean> => {
        try {
            const value = this.parseInput(input, options);
            return await this._channelsManager.request<boolean>(this, WRITE_ANSWER_TIMEOUT, (ipc, ioId) => {
                ipc.sendFromRendererProcess("pva-put", {
                    channelName: this.getChannelName(), ioId, value, valuePvRequest: this.getValuePvRequest(),
                    stateName: typeof value === "number" ? this.getEnumChoices()[value] : undefined, ...options.bitChange,
                });
            }) ?? false;
        } catch (error) {
            Log.error("Nothing was written to", this.getChannelName(), String(error));
            return false;
        }
    };

    /** @throws when the input does not fit the channel */
    parseInput = (input: type_IaValue, { isHexadecimal }: type_inputOptions = {}): type_pva_value => {
        // Reject writes until the channel has completed its initial connection.
        if (!this.isConnected()) {
            throw new Error("the PV is not connected");
        }
        // a single read can be answered before the first metadata
        if (this._needsMetadata) {
            throw new Error("the type of the PV is not known yet");
        }

        if (this.isEnum()) {
            const choices = this.getEnumChoices();
            const [state, ...others] = [input].flat();
            if (state === undefined || others.length > 0) {
                throw new Error("the PV has space for one state, not for an array");
            }
            return parseEnumInput(state, choices, choices.length, isHexadecimal);
        }

        const type = this.getPvaFieldType(this.getValuePvRequest());
        if (type === undefined) {
            throw new Error("the type of the PV is not known");
        }
        if (!this.canPut()) {
            throw new Error("this field only describes the value of the PV");
        }
        return parsePvaInput(input, type, this.getUnit(), isHexadecimal);
    };

    /** An enum_t has the fields index and choices. */
    isEnum = () => this.getValuePvRequest().endsWith("index");

    // ----------------- pva type and data ------------------

    getPvaType = (): PvaFieldType => {
        return this._pvaType;
    };

    getValue = (): type_pva_value | undefined => this.getPvaFieldData(this.getValuePvRequest());

    getPvaData = (): any => {
        return this._pvaData;
    };

    getPvRequest = (): string => {
        return this._pvRequest;
    };

    /** Path of the value field, relative to the pv request of this channel. */
    getValuePvRequest = (): type_pva_value_pv_request => {
        return this._valuePvRequest;
    };

    /**
     * Input arg subPvRequest is the path relative to the pv request of this channel.
     * 
     * It returns the type of the subPvRequest.
     */
    getPvaFieldType = (subPvRequest = "") => {
        return pvaFieldType(this.getPvaType(), this.calcFieldPath(subPvRequest));
    };

    private calcFieldPath = (subPvRequest: string) => {
        return [this.getPvRequest(), subPvRequest].filter(Boolean).join(".");
    };

    /** Whether a PUT may go to the field with the value, see canPutPvaField(). */
    private canPut = () => canPutPvaField(this.getPvaType(), this.calcFieldPath(this.getValuePvRequest()));

    getPvaFieldData = (subPvRequest: string = "", pvaData = this.getPvaData()) => {
        if (pvaData === undefined) {
            return undefined;
        }

        const pvRequest = [this.getPvRequest(), subPvRequest]
            .filter((part) => part !== "")
            .join(".");
        if (pvRequest === "") {
            return pvaData;
        }
        const pvRequestArray = pvRequest.split(".");

        let result: any = pvaData;
        for (const field of pvRequestArray) {
            result = result?.[field];
        }
        return result;
    }

    // --------------------- lifecycle ---------------------

    /**
     * Detach this channel from one widget.
     *
     * The last widget releases the channel: it is removed from the ChannelsManager, its pending requests
     * are rejected, and the main process is told that this display window does not need it any more.
     */
    destroy = (widgetKey: string) => {
        if (this._channelsManager.release(this, widgetKey)) {
            this._channelsManager.getIpc().sendFromRendererProcess("destroy-pva-channel", { channelName: this.getChannelName() });
        }
    };

    // ----------------------- getters ------------------------

    // These getters read only the renderer-side cache of the structure.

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
    getValueForDisplay = (raw: boolean = false): type_pva_value | undefined => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return this.getChannelName();
        }
        if (!this.isConnected()) {
            return this.getChannelName();
        }

        const value = this.getPvaFieldData(this.getValuePvRequest());

        // Convert a cached enum index to its display label when requested.
        if (raw === false && this.isEnum()) {
            const label = this.getEnumChoices()[value];
            return label === undefined ? value : `${label}`;
        }
        return value;
    };

    /**
     * Return the cached PV Access alarm severity.
     *
     * Editing mode, and a structure without an alarm field, return
     * {@link PVA_ALARM_SEVRITY.NO_ALARM}. A disconnected channel returns
     * `INVALID`. An alarm field without a usable severity, and a channel whose
     * first sample has not arrived, return `UNDEFINED`.
     *
     * @returns Normalized PVA alarm severity.
     */
    getSeverity = (): PVA_ALARM_SEVRITY => {
        // Editing mode suppresses runtime alarm styling.
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return PVA_ALARM_SEVRITY.NO_ALARM;
        }

        // if not connected
        if (!this.isConnected()) {
            return PVA_ALARM_SEVRITY.INVALID;
        }

        // without a first sample nothing is known yet, so it must not look like a good value
        if (this.hasNoSample()) {
            return PVA_ALARM_SEVRITY.UNDEFINED;
        }

        const alarm = this.getPvaFieldData("alarm");
        if (alarm === undefined && this.getPvaFieldType("alarm") === undefined) {
            return PVA_ALARM_SEVRITY.NO_ALARM;
        }
        const severityNum: unknown = alarm?.severity;
        return typeof severityNum === "number" && Number.isInteger(severityNum) && severityNum >= 0 && severityNum <= 3
            ? severityNum
            : PVA_ALARM_SEVRITY.UNDEFINED;
    }

    getSeverityStr = () => {
        const severityNum = this.getSeverity();
        return PVA_ALARM_SEVRITY[severityNum];
    }

    /** The channel is connected, but its first sample has not arrived. */
    hasNoSample = (): boolean => {
        const data: unknown = this._pvaData;
        return data === undefined || (typeof data === "object" && data !== null && !Array.isArray(data) && Object.keys(data).length === 0);
    }

    /**
     * Return the cached PV Access alarm status.
     *
     * Editing mode and a disconnected channel return {@link PVA_ALARM_STATUS.NONE}.
     * Values `0` through `7` map to the standard PVA alarm statuses; a missing or
     * unsupported value maps to {@link PVA_ALARM_STATUS.UNDEFINED}.
     *
     * @returns Current normalized PVA alarm status.
     */
    getStatus = (): PVA_ALARM_STATUS => {
        // Editing mode suppresses runtime alarm styling.
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return PVA_ALARM_STATUS.NONE;
        }

        // if not connected
        if (!this.isConnected()) {
            return PVA_ALARM_STATUS.NONE;
        }

        const statusNum = this.getPvaFieldData("alarm.status");
        if (statusNum === 0) {
            return PVA_ALARM_STATUS.NONE;
        } else if (statusNum === 1) {
            return PVA_ALARM_STATUS.DEVICE;
        } else if (statusNum === 2) {
            return PVA_ALARM_STATUS.DRIVER;
        } else if (statusNum === 3) {
            return PVA_ALARM_STATUS.RECORD;
        } else if (statusNum === 4) {
            return PVA_ALARM_STATUS.DB;
        } else if (statusNum === 5) {
            return PVA_ALARM_STATUS.CONF;
        } else if (statusNum === 6) {
            return PVA_ALARM_STATUS.UNDEFINED;
        } else if (statusNum === 7) {
            return PVA_ALARM_STATUS.CLIENT;
        } else {
            return PVA_ALARM_STATUS.UNDEFINED;
        }
    };

    getStatusStr = () => {
        const alarmStatusNum = this.getStatus();
        return PVA_ALARM_STATUS[alarmStatusNum];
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
        const unit = this.getPvaFieldData("display.units");
        if (typeof unit === "string") {
            return unit;
        } else {
            return "";
        }
    };

    /**
     * Return the effective write permission for this display window.
     *
     * PV Access does not tell the client whether it may write. A field is writable
     * when its type can be written, and the server refuses the write if necessary.
     *
     * @returns `NOT_AVAILABLE` in editing mode and while disconnected, `READ_ONLY`
     * when the selected profile disables PUT, for a structure or for a field that only describes the value, otherwise `READ_WRITE`.
     */
    getAccessRight = (): Channel_ACCESS_RIGHTS => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        }
        if (!this._channelsManager.getRoot().getDisplayWindowClient().allowPut()) {
            return Channel_ACCESS_RIGHTS.READ_ONLY;
        }
        if (!this.isConnected()) {
            return Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        }
        return isWritablePvaType(this.getPvaFieldType(this.getValuePvRequest())) && this.canPut()
            ? Channel_ACCESS_RIGHTS.READ_WRITE
            : Channel_ACCESS_RIGHTS.READ_ONLY;
    };

    getAccessRightStr = () => {
        const right = this.getAccessRight();
        return Channel_ACCESS_RIGHTS[right];
    }

    /** Undefined if it is unavailable. A server sends NaN for a limit that is not set, and a large integer comes as text. */
    private getLimit = (path: string): number | undefined => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        const value: unknown = this.getPvaFieldData(path);
        const limit = typeof value === "string" ? Number(value) : value;
        return typeof limit === "number" && Number.isFinite(limit) ? limit : undefined;
    };

    /**
     * Return the cached upper display limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getUpperDisplayLimit = (): number | undefined => {
        return this.getLimit("display.limitHigh");
    };

    /**
     * Return the cached lower display limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getLowerDisplayLimit = (): number | undefined => {
        return this.getLimit("display.limitLow");
    };

    /**
     * Return the cached upper control limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getUpperCtrlLimit = (): number | undefined => {
        return this.getLimit("control.limitHigh");
    };

    /**
     * Return the cached lower control limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getLowerCtrlLimit = (): number | undefined => {
        return this.getLimit("control.limitLow");
    };

    /**
     * Return the cached upper alarm limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getUpperAlarmLimit = (): number | undefined => {
        return this.getLimit("valueAlarm.highAlarmLimit");
    };

    /**
     * Return the cached lower alarm limit.
     *
     * @returns Cached limit, `0` while editing, or `undefined` when unavailable.
     */
    getLowerAlarmLimit = (): number | undefined => {
        return this.getLimit("valueAlarm.lowAlarmLimit");
    };

    /**
     * Return the cached time stamp as an {@link EpicsDate}.
     *
     * `secondsPastEpoch` is measured from the Unix epoch and `nanoseconds` is
     * converted to milliseconds. Editing mode and unavailable time stamp fields
     * return the EPICS epoch.
     *
     * @returns Cached timestamp, or the EPICS epoch when unavailable.
     */
    getTimeStamp = (): EpicsDate => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return EpicsDate.fromEpicsTimeMs(0);
        }
        const secondsPastEpoch = this.getPvaFieldData("timeStamp.secondsPastEpoch");
        const nanoseconds = this.getPvaFieldData("timeStamp.nanoseconds");
        if (typeof secondsPastEpoch === "number" && typeof nanoseconds === "number") {
            return EpicsDate.fromUnixTimeMs(calcTimeMs(secondsPastEpoch, nanoseconds));
        } else {
            return EpicsDate.fromEpicsTimeMs(0);
        }
    };

    /**
     * Return the cached display precision.
     *
     * @returns Cached precision, or `undefined` while editing and for a structure without this field.
     */
    getPrecision = (): number | undefined => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return undefined;
        }
        const precision: unknown = this.getPvaFieldData("display.precision");
        return typeof precision === "number" ? Math.max(precision, 0) : undefined;
    };

    /**
     * Return the cached labels for an enum channel.
     *
     * @returns The choices of the enum_t, or an empty array in editing mode or when
     * they are unavailable.
     */
    getEnumChoices = (): string[] => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return [];
        }
        const valuePvRequest = this.getValuePvRequest();
        const choices = this.getPvaFieldData(valuePvRequest === "index" ? "choices" : "value.choices");
        if (Array.isArray(choices)) {
            return choices;
        } else {
            return [];
        }
    };

    /**
     * Return the number of enum labels reported by the channel.
     *
     * @returns The number of choices, or `0` in editing mode or when they are
     * unavailable.
     */
    getNumerOfStringsUsed = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getEnumChoices().length;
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

    getChannelName = (): string => {
        return this._channelName;
    };

    getState = (): ChannelState => {
        return this._state;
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

    addWidgetKey = (widgetKey: string) => {
        this._widgetKeys.add(widgetKey);
    };
}
