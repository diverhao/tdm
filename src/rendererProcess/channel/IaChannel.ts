import { CA_ALARM_SEVRITY, CA_ALARM_STATUS, Channel_ACCESS_RIGHTS, parseIaChannelName, type_IaValue, verifyChannelName } from "../../common/Epics";
import { EpicsDate } from "../../common/EpicsTime";
import type { type_iaChannelInfo } from "../../common/GlobalVariables";
import { Log } from "../../common/Log";
import { ChannelState, g_widgets1 } from "../global/GlobalVariables";
import { ChannelsManager } from "./ChannelsManager";


/**
 * Internal Access (IA) channel class.
 * 
 * There are 2 derived classes, Local channel (class LocChannel) and Global channel (GlbChannel)
 * 
 * the data type can change any time, e.g. a string type IA value can be changed to a number type
 * 
 * An IA channel always exists, if it does not exist on server side yet, the server should start it
 * 
 * An internal channel can carry the following types of data
 *  - number,        loc://ABC, loc://ABC = 3.2
 *  - string,        loc://ABC = "AAA"
 *  - number array,  loc://ABC = [1,2,3]
 *  - string array,  loc://ABC = ["A", "B"]
 *  - enum,          loc://ABC:["OFF", "ON"] = 0
 * 
 * Its value and data type can be changed during runtime.
 * 
 * Assume the provided channel name is a legitimate internal name. These are acceptable input arguments:
 * loc://ABC        // default is a number with 0 value
 * loc://ABC  = 3.2
 * loc://ABC  = "ABC"
 * loc://ABC  = ["A", "B"]
 * loc://ABC  = [1,2,3]
 * loc://ABC:["OFF", "ON"] // default to 0
 * loc://ABC:["OFF", "ON"] = 1
 * 
 * glb://ABC
 * glb://ABC  = 3.2
 * glb://ABC  = "ABC"
 * glb://ABC  = ["A", "B"]
 * glb://ABC  = [1,2,3]
 * glb://ABC:["OFF", "ON"]
 * glb://ABC:["OFF", "ON"] = 1
 * 
 * 
 */
export abstract class IaChannel {
    private readonly _channelName: string = "";
    private _value: type_IaValue = 0;
    private _enumChoices: string[] = []; // enum type
    private _timeStamp: EpicsDate = EpicsDate.fromEpicsTimeMs(0);
    private _widgetKeys: Set<string> = new Set();
    private _state: ChannelState = ChannelState.NOT_CONNECTED;
    private _channelsManager: ChannelsManager;

    constructor(channelInfo: type_iaChannelInfo,
        widgetKey: string,
        channelsManager: ChannelsManager,
    ) {
        this._channelName = channelInfo.channelName;
        this._enumChoices = channelInfo.enumChoices;
        this._value = channelInfo.value;
        this._widgetKeys.add(widgetKey);
        this._channelsManager = channelsManager;
    }

    // --------------------- GET and PUT ---------------------------------

    abstract getMeta(): void;
    abstract get(ioTimeout: number): void;
    abstract put(valueStr: string): void;
    abstract destroy(widgetKey: string): void;

    /**
     * Cache a GET (or monitor) result from the main process and mark every widget
     * that uses this channel for re-rendering.
     *
     * Widgets are only added to the force-update set; this method does not flush.
     * The display is redrawn on the next `g_flushWidgets()` call.
     *
     * Also used as {@link handleMonitorResult}.
     *
     * @param secondsSinceEpoch whole seconds since the EPICS epoch (1990-01-01 00:00:00 UTC)
     * @param nanoSeconds nanoseconds past `secondsSinceEpoch`
     * @param enumChoices enum choice strings; empty if the channel is not an enum
     * @param value the channel's new value
     */
    handleGetResult = (secondsSinceEpoch: number, nanoSeconds: number, enumChoices: string[], value: type_IaValue) => {
        this.setTimeStamp(EpicsDate.fromEpicsTimeMs(secondsSinceEpoch * 1000 + nanoSeconds / 1000000));
        this.setValue(value);
        this.setEnumChoices(enumChoices);
        // the main process has answered, so the channel is live
        this.setState(ChannelState.CONNECTED);
        for (const widgetKey of this.getWidgetKeys()) {
            g_widgets1.addToForceUpdateWidgets(widgetKey);
        }
    }

    handleMonitorResult = this.handleGetResult;


    /**
     * Parse input using the cached value's type; non-empty enum choices identify
     * an enum. Arrays accept comma-separated or JSON syntax.
     *
     * An empty cached array is treated as `number[]`; distinguishing it from an
     * empty `string[]` would require storing an explicit value type.
     *
     * @throws When the input cannot be represented by the channel's current type.
     */
    parseInput = (iaValueStr: string): type_IaValue => {
        const enumChoices = this.getEnumChoices();
        if (enumChoices.length > 0) {
            const input = iaValueStr.trim();
            const choiceIndex = enumChoices.indexOf(input);
            if (choiceIndex !== -1) {
                return choiceIndex;
            }

            if (input === "") {
                throw new Error("Enum input cannot be empty");
            }
            const numericIndex = Number(input);
            if (!Number.isInteger(numericIndex)
                || numericIndex < 0
                || numericIndex >= enumChoices.length) {
                throw new Error(`Invalid enum value: ${iaValueStr}`);
            }
            return numericIndex;
        }

        const currentValue = this.getValue();
        if (typeof currentValue === "number") {
            return this.parseNumberInput(iaValueStr);
        }
        if (typeof currentValue === "string") {
            return iaValueStr;
        }
        if (!Array.isArray(currentValue)) {
            throw new Error("Internal channel has an unsupported value type");
        }

        if (currentValue.length === 0 || currentValue.every((value) => typeof value === "number")) {
            const arrayValue = this.parseArrayInput(iaValueStr);
            return arrayValue.map((value) => {
                if (typeof value !== "string" && typeof value !== "number") {
                    throw new Error(`Invalid number-array element: ${String(value)}`);
                }
                return this.parseNumberInput(String(value));
            });
        }

        if (currentValue.every((value) => typeof value === "string")) {
            const arrayValue = this.parseArrayInput(iaValueStr);
            if (!arrayValue.every((value) => typeof value === "string")) {
                throw new Error("String-array input must contain only strings");
            }
            return arrayValue;
        }

        throw new Error("Internal channel array has mixed element types");
    };

    private parseNumberInput = (valueStr: string): number => {
        const input = valueStr.trim();
        if (input === "") {
            throw new Error("Numeric input cannot be empty");
        }
        const value = Number(input);
        if (!Number.isFinite(value)) {
            throw new Error(`Invalid numeric value: ${valueStr}`);
        }
        return value;
    };

    private parseArrayInput = (valueStr: string): Array<string | number> => {
        const input = valueStr.trim();
        if (input === "") {
            return [];
        }

        if (input.startsWith("[") || input.endsWith("]")) {
            let value: unknown;
            try {
                value = JSON.parse(input);
            } catch {
                throw new Error(`Invalid JSON array: ${valueStr}`);
            }
            if (!Array.isArray(value)) {
                throw new Error(`Expected an array: ${valueStr}`);
            }
            if (!value.every((element) => typeof element === "string" || typeof element === "number")) {
                throw new Error("Array input must contain only strings or numbers");
            }
            return value;
        }

        return valueStr.split(",").map((value) => value.trim());
    };


    // ------------------------ getter and setters -----------------------

    getDisplayWindowId = (): string => {
        return g_widgets1.getRoot().getDisplayWindowClient().getWindowId()
    }

    getEnumChoices = (): string[] => {
        return this._enumChoices;
    }

    setEnumChoices = (newEnumChoices: string[]): void => {
        this._enumChoices = newEnumChoices;
    }

    getValue = (): type_IaValue => {
        return this._value;
    }

    setValue = (newValue: type_IaValue): void => {
        this._value = newValue;
    }

    getTimeStamp = (): EpicsDate => {
        return this._timeStamp;
    }

    setTimeStamp = (newTimeStamp: EpicsDate): void => {
        this._timeStamp = newTimeStamp;
    }

    getChannelName = () => {
        return this._channelName;
    }

    // ------------- CA/PVA-compatible getters ----------------
    // CaChannel and PvaChannel have these getters too, so a widget can call
    // them on any channel. An IA channel has no alarm, units, limits or server,
    // so those return "none" values that make the widget fall back to its own
    // settings. Editing-mode behavior matches CaChannel.

    /**
     * The value to show in a widget.
     *
     * - Editing mode, or no reply from the main process yet: the channel name.
     * - Enum channel and `raw` is `false`: the choice string, e.g. `"ON"`.
     *   If the index has no choice, the index itself.
     * - Otherwise: the stored value.
     *
     * @param raw `true` to get an enum's index instead of its choice string
     */
    getValueForDisplay = (raw: boolean = false): type_IaValue => {
        if (!this.isConnected()) {
            return this.getChannelName();
        }
        const value = this.getValue();
        if (raw === false && this.isEnumType() && typeof value === "number") {
            const choice = this.getEnumChoices()[value];
            if (choice !== undefined) {
                return choice;
            }
        }
        return value;
    };

    /** Always `NO_ALARM`: an IA channel has no alarm. */
    getSeverity = (): CA_ALARM_SEVRITY => {
        return CA_ALARM_SEVRITY.NO_ALARM;
    };

    /** Always `"NO_ALARM"`. */
    getSeverityStr = (): string => {
        return CA_ALARM_SEVRITY[this.getSeverity()];
    };

    /** Always `NO_ALARM`: an IA channel has no alarm. */
    getStatus = (): CA_ALARM_STATUS => {
        return CA_ALARM_STATUS.NO_ALARM;
    };

    /** Always `"NO_ALARM"`. */
    getStatusStr = (): string => {
        return CA_ALARM_STATUS[this.getStatus()];
    };

    /** Always `""`: an IA channel has no units. */
    getUnit = (): string => {
        return "";
    };

    /** Always `undefined`: the widget uses its own precision. */
    getPrecision = (): number | undefined => {
        return undefined;
    };

    // The 8 limit getters: always `undefined`, so the widget uses its own range.

    getUpperDisplayLimit = (): number | undefined => {
        return undefined;
    };

    getLowerDisplayLimit = (): number | undefined => {
        return undefined;
    };

    getUpperWarningLimit = (): number | undefined => {
        return undefined;
    };

    getLowerWarningLimit = (): number | undefined => {
        return undefined;
    };

    getUpperCtrlLimit = (): number | undefined => {
        return undefined;
    };

    getLowerCtrlLimit = (): number | undefined => {
        return undefined;
    };

    getUpperAlarmLimit = (): number | undefined => {
        return undefined;
    };

    getLowerAlarmLimit = (): number | undefined => {
        return undefined;
    };

    /**
     * Whether a widget may write this channel.
     *
     * - Editing mode: `NOT_AVAILABLE`
     * - The profile's "Disable PUT" is on: `READ_ONLY`
     * - Otherwise: `READ_WRITE`
     *
     * Same rules as CaChannel; an IA channel itself never restricts writing.
     */
    getAccessRight = (): Channel_ACCESS_RIGHTS => {
        if (g_widgets1.isEditing()) {
            return Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        }
        if (g_widgets1.getRoot().getDisplayWindowClient().allowPut() === false) {
            return Channel_ACCESS_RIGHTS.READ_ONLY;
        }
        return Channel_ACCESS_RIGHTS.READ_WRITE;
    };

    getAccessRightStr = (): string => {
        return Channel_ACCESS_RIGHTS[this.getAccessRight()];
    };

    /** Always `""`: an IA channel has no server. */
    getServerAddr = (): string => {
        return "";
    };

    /** Whether the channel has enum choices. */
    isEnumType = (): boolean => {
        return this.getEnumChoices().length > 0;
    };

    /** Number of enum choices; `0` in editing mode, like CaChannel. */
    getNumerOfStringsUsed = (): number => {
        if (g_widgets1.isEditing()) {
            return 0;
        }
        return this.getEnumChoices().length;
    };

    // -------------------- widgets ----------------

    addWidgetKey = (widgetKey: string) => {
        this.getWidgetKeys().add(widgetKey);
    };

    removeWidgetKey = (widgetKey: string) => {
        this.getWidgetKeys().delete(widgetKey);
    };

    emptyWidgetKeys = () => {
        this._widgetKeys.clear();
    };

    getWidgetKeys = (): Set<string> => {
        return this._widgetKeys;
    };

    getState = () => {
        return this._state;
    }

    setState = (newState: ChannelState) => {
        this._state = newState;
    }

    /**
     * Whether the channel's state is `ChannelState.CONNECTED`.
     *
     * Same as CaChannel's and PvaChannel's `isConnected()`.
     */
    isConnected = (): boolean => {
        return this.getState() === ChannelState.CONNECTED;
    }

    getChannelsManager = () => {
        return this._channelsManager;
    }

}
