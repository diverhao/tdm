import {
    ChannelProtocol,
    Channel_ACCESS_RIGHTS,
    Channel_DBR_TYPE,
    type_dbrData,
    verifyDbrData,
    CA_ALARM_STATUS,
    CA_ALARM_SEVRITY,
} from "../../common/Epics";
import { ChannelState } from "../global/GlobalVariables";
import { IO_TYPE } from "./ReadWriteIos";
import * as GlobalMethods from "../../common/GlobalMethods";
import { Log } from "../../common/Log";
import { EpicsDate } from "../../common/EpicsDate";
import type { type_dbr_value } from "../../common/Epics";
import type { ChannelsManager } from "./ChannelsManager";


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
        return this._channelsManager.request<type_dbrData>(this, IO_TYPE.READ, ioTimeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("ca-get", { channelName: this.getChannelName(), ioTimeout, ioId });
        });
    };

    getMeta = (ioTimeout: number = 0) => {
        return this._channelsManager.request<boolean>(this, IO_TYPE.READ, ioTimeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("ca-get-meta", { channelName: this.getChannelName(), ioTimeout, ioId });
        });
    };

    monitor = () => {
        this._channelsManager.getIpc().sendFromRendererProcess("ca-monitor", { channelName: this.getChannelName() });
    };

    handleGetResult = (newDbrData: type_dbrData) => {
        this.appendToDbrData(newDbrData);
        this.setState(ChannelState.CONNECTED);
    };

    handleGetMetaResult = (newDbrGrData: type_dbrData, serverAddr: string, dataType: Channel_DBR_TYPE, dataCount: number, accessRight: Channel_ACCESS_RIGHTS) => {
        this.appendToDbrData(newDbrGrData);
        this.setServerAddr(serverAddr);
        this.setValueCount(dataCount);
        this.setValueType(dataType);
        this.setAccessRight(accessRight);

        this.setState(ChannelState.CONNECTED);

    }

    put = async (input: string): Promise<boolean> => {
        try {
            const value = this.parseInput(input);
            return await this._channelsManager.request<boolean>(this, IO_TYPE.WRITE, 1, (ipc, ioId) => {
                ipc.sendFromRendererProcess("ca-put", {
                    channelName: this.getChannelName(), ioId, dbrData: { value },
                });
            }) ?? false;
        } catch (error) {
            Log.error(error);
            return false;
        }
    };

    private parseInput = (dbrValueStr: string): type_dbr_value => {

        // Reject writes until the channel has completed its initial connection.
        if (this.getState() !== ChannelState.CONNECTED) {
            throw new Error("Failed to parse input value");
        }

        // Require a supported DBR type before interpreting the input.
        const dbrType = this.getValueType();
        if (dbrType === Channel_DBR_TYPE.NOT_AVAILABLE || dbrType > 34) {
            throw new Error("Channel has no DBR type yet or DBR type wrong");
        }

        const dbrTypeBase = dbrType % 7;

        // DBR_STRING input is scalar; string arrays are not supported.
        if (dbrTypeBase === Channel_DBR_TYPE.DBR_STRING) {
            // Enforce the parser's 39-character DBR_STRING limit.
            return dbrValueStr.slice(0, 39);
        }

        const strArr = dbrValueStr.split(",");
        let result: number[] = [];
        for (const str of strArr) {
            result.push(this.parseScalarInputForNumber(str, dbrTypeBase));
        }

        if (result.length > this.getValueCount()) {
            throw new Error("Trying to PUT more elements than data count");
        }

        if (result.length === 1) {
            return result[0]; // Preserve scalar input as a scalar DBR value.
        } else {
            return result; // Preserve multiple elements as a DBR array value.
        }
    }


    private parseScalarInputForEnum = (dbrValueStr: string): number => {
        const strings = this.getDbrData().strings;
        if (!Array.isArray(strings)) {
            throw new Error("No strings for DBR enum");
        }

        if (strings.includes(dbrValueStr.trim())) {
            // Prefer an exact enum-label match over numeric parsing.
            return strings.indexOf(dbrValueStr.trim());
        } else {
            // Otherwise interpret the input as a numeric enum index.
            const valueFloat = parseFloat(dbrValueStr);
            if (isNaN(valueFloat) || valueFloat > 32767 || valueFloat < 0) {
                throw new Error(`Failed to parse value ${dbrValueStr} or overflow`);
            } else {
                return Math.trunc(valueFloat);
            }
        }
    }


    /**
     * Parse one numeric input element according to its base DBR type.
     *
     * Enum elements may be either numeric indices or labels. Integer-like values
     * are truncated toward zero after their range is validated.
     *
     * @param dbrValueStr User-entered scalar element.
     * @param dbrTypeBase Base DBR type used for parsing and range validation.
     * @returns Parsed numeric DBR value.
     * @throws When the value is invalid, outside the supported range, or has an
     * unsupported DBR type.
     */
    private parseScalarInputForNumber = (dbrValueStr: string, dbrTypeBase: Channel_DBR_TYPE): number => {


        if (dbrTypeBase === Channel_DBR_TYPE.DBR_INT) {
            const valueFloat = parseFloat(dbrValueStr);
            if (isNaN(valueFloat) || valueFloat > 32767 || valueFloat < -32768) {
                throw new Error(`Failed to parse value ${dbrValueStr} or overflow`);
            } else {
                return Math.trunc(valueFloat);
            }
        } else if (dbrTypeBase === Channel_DBR_TYPE.DBR_FLOAT) {
            const valueFloat = parseFloat(dbrValueStr);
            if (isNaN(valueFloat) || valueFloat > 3.4028234663852886e38 || valueFloat < -3.4028234663852886e38) {
                throw new Error(`Failed to parse value ${dbrValueStr} or overflow`);
            } else {
                return valueFloat;
            }
        } else if (dbrTypeBase === Channel_DBR_TYPE.DBR_ENUM) {
            return this.parseScalarInputForEnum(dbrValueStr);
        } else if (dbrTypeBase === Channel_DBR_TYPE.DBR_CHAR) {
            const valueFloat = parseFloat(dbrValueStr);
            if (isNaN(valueFloat) || valueFloat > 127 || valueFloat < 0) {
                throw new Error(`Failed to parse value ${dbrValueStr} or overflow`);
            } else {
                return Math.trunc(valueFloat);
            }
        } else if (dbrTypeBase === Channel_DBR_TYPE.DBR_LONG) {
            const valueFloat = parseFloat(dbrValueStr);
            if (isNaN(valueFloat) || valueFloat > 2147483647 || valueFloat < -2147483648) {
                throw new Error(`Failed to parse value ${dbrValueStr} or overflow`);
            } else {
                return Math.trunc(valueFloat);
            }
        } else if (dbrTypeBase === Channel_DBR_TYPE.DBR_DOUBLE) {
            const valueFloat = parseFloat(dbrValueStr);
            if (isNaN(valueFloat) || !Number.isFinite(valueFloat)) {
                throw new Error(`Failed to parse value ${dbrValueStr} or overflow`);
            } else {
                return valueFloat;
            }
        } else {
            throw new Error(`Unknown DBR type ${dbrTypeBase}`);
        }
    };

    destroy = (widgetKey: string) => {
        if (this._channelsManager.release(this, widgetKey)) {
            this._channelsManager.getIpc().sendFromRendererProcess("destroy-ca-channel", { channelName: this.getChannelName() });
        }
    };

    // ----------------------- getters ------------------------

    // Display metadata is initialized from DBR_GR data and subsequently updated by
    // monitored DBR_TIME data. These getters read only the renderer-side cache.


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


        let value = this.getDbrData()["value"];

        // Convert a cached enum index to its display label when requested.
        if (raw === false) {
            const choices = this.getDbrData().strings;
            if (choices !== undefined && typeof value === "number") {
                const result = choices[value];
                if (typeof result === "string") {
                    return result;
                }
            }
        }
        return value;
    };


    /**
     * Return the cached Channel Access alarm severity.
     *
     * Editing mode always returns {@link CA_ALARM_SEVRITY.NO_ALARM}. Cached values
     * `0`, `1`, and `2` map to `NO_ALARM`, `MINOR`, and `MAJOR`; every other or
     * missing value maps to `INVALID`.
     *
     * @returns Normalized CA alarm severity.
     */
    getSeverity = (): CA_ALARM_SEVRITY => {
        // Editing mode suppresses runtime alarm styling.
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return CA_ALARM_SEVRITY.NO_ALARM;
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

    /**
     * Return the cached upper display limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getUpperDisplayLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["upper_display_limit"] ?? 0;
    };

    /**
     * Return the cached lower display limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getLowerDisplayLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["lower_display_limit"] ?? 0;
    };

    /**
     * Return the cached upper warning limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getUpperWarningLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["upper_warning_limit"] ?? 0;
    };

    /**
     * Return the cached lower warning limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getLowerWarningLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["lower_warning_limit"] ?? 0;
    };

    /**
     * Return the cached upper control limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getUpperCtrlLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["upper_ctrl_limit"] ?? 0;
    };

    /**
     * Return the cached lower control limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getLowerCtrlLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["lower_ctrl_limit"] ?? 0;
    };

    /**
     * Return the cached upper alarm limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getUpperAlarmLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["upper_alarm_limit"] ?? 0;
    };

    /**
     * Return the cached lower alarm limit.
     *
     * @returns Cached limit, or `0` while editing or when unavailable.
     */
    getLowerAlarmLimit = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["lower_alarm_limit"] ?? 0;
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
     * @returns Cached precision, or `0` while editing or when unavailable.
     */
    getPrecision = (): number => {
        if (this._channelsManager.getRoot().getWindowState().isEditing()) {
            return 0;
        }
        return this.getDbrData()["precision"] ?? 0;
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

    /**
     * Determine whether the channel's native DBR type is `DBR_ENUM`.
     *
     * @returns `true` for a native enum channel; otherwise `false`.
     */
    isEnumType = (): boolean => {
        return this.getValueType() === Channel_DBR_TYPE.DBR_ENUM;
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

    /**
     * Get the ChannelsManager that created this channel and keeps it in its channels.
     */
    getChannelsManager = (): ChannelsManager => {
        return this._channelsManager;
    };

    /**
     * Return the channel's accumulated DBR data.
     *
     * The returned object is the live cache rather than a defensive copy.
     *
     * @returns Mutable cached DBR data object.
     */
    getValue = () => this.getDbrData().value;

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

    setValueCount = (newValueCount: number): void => {
        this._valueCount = newValueCount;
    };

    setValueType = (newValueType: Channel_DBR_TYPE): void => {
        this._valueType = newValueType;
    };

    setServerAddr = (newServerAddr: string): void => {
        this._serverAddr = newServerAddr;
    };

    setAccessRight = (newAccessRight: Channel_ACCESS_RIGHTS): void => {
        this._accessRight = newAccessRight;
    };

    addWidgetKey = (widgetKey: string) => {
        this._widgetKeys.add(widgetKey);
    };

    removeWidgetKey = (widgetKey: string) => {
        this._widgetKeys.delete(widgetKey);
    };

    emptyWidgetKeys = () => {
        this._widgetKeys.clear();
    };

    setDbrData = (newDbrData: type_dbrData): void => {
        this._dbrData = newDbrData;
    };

    emptyDbrData = () => {
        this._dbrData = {
            value: 0,
            status: CA_ALARM_STATUS.UDF,
            severity: CA_ALARM_SEVRITY.INVALID,
            secondsSinceEpoch: 0,
            nanoSeconds: 0,
        };
    };

    /**
     * Validate and merge one or more DBR updates into the channel cache.
     *
     * Array entries are processed in order. Invalid entries are logged and
     * skipped; valid entries are deep-merged so omitted metadata fields retain
     * their previous cached values.
     *
     * @param newDbrData Single DBR update or ordered collection of updates.
     */
    appendToDbrData = (newDbrData: type_dbrData | type_dbrData[]) => {
        if (Array.isArray(newDbrData)) {
            for (const dbrData of newDbrData) {
                if (!verifyDbrData(dbrData)) {
                    Log.error("Failed to verify DBR data for", this.getChannelName());
                    continue;
                }
                // Preserve cached fields omitted by this update.
                this.setDbrData(GlobalMethods.deepMerge(this._dbrData, dbrData, false));
            }
        } else {
            if (!verifyDbrData(newDbrData)) {
                Log.error("Failed to verify DBR data for", this.getChannelName());
                return;
            }
            // Preserve cached fields omitted by this update.
            this.setDbrData(GlobalMethods.deepMerge(this._dbrData, newDbrData, false));
        }
    };
}
