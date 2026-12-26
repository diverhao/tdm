import { CA_ALARM_SEVRITY, CA_ALARM_STATUS, Channel_ACCESS_RIGHTS, ChannelProtocol } from "../../common/Epics";
import type { type_iaChannelInfo, type_IaValue, type_global_channel_data } from "../../common/Epics";
import { EpicsDate } from "../../common/EpicsDate";
import { Log } from "../../common/Log";
import { ChannelState } from "../global/GlobalVariables";
import type { ChannelsManager } from "./ChannelsManager";
import { parseInternalInput } from "./parseInternalInput";
import type { type_inputOptions } from "./type_inputOptions";

/** An internal variable shared by displays in the same main process. */
export class GlbChannel {
    readonly protocol = ChannelProtocol.GLB;
    private readonly name: string;
    private readonly widgetKeys = new Set<string>();
    private value: type_IaValue;
    private isEmptyTextArray = false;
    private enumChoices: string[];
    private timeStamp = EpicsDate.fromEpicsTimeMs(0);
    private state = ChannelState.NOT_CONNECTED;

    constructor(info: type_iaChannelInfo, widgetKey: string, private readonly manager: ChannelsManager) {
        this.name = info.channelName;
        this.enumChoices = info.enumChoices;
        this.value = info.value;
        this.widgetKeys.add(widgetKey);
    }

    getMeta(timeout = 0) {
        return this.manager.request<boolean>(this, timeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("global-channel-get-meta", {
                channelName: this.name, ioId, initialValue: this.value, enumChoices: this.enumChoices,
            });
        });
    }

    get(timeout = 1) {
        return this.manager.request<type_global_channel_data>(this, timeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("global-channel-get", { channelName: this.name, ioId });
        });
    }

    async put(input: type_IaValue, process = false, options: type_inputOptions = {}): Promise<boolean> {
        try {
            const value = process ? input : this.parseInput(input, options);
            return await this.manager.request<boolean>(this, 1, (ipc, ioId) => {
                ipc.sendFromRendererProcess("global-channel-put", { channelName: this.name, ioId, value, process });
            }) ?? false;
        } catch (error) {
            Log.error("Nothing was written to", this.name, String(error));
            return false;
        }
    }

    monitor() {
        this.manager.getIpc().sendFromRendererProcess("global-channel-monitor", { channelName: this.name });
    }

    destroy(widgetKey: string) {
        if (this.manager.release(this, widgetKey)) {
            this.manager.getIpc().sendFromRendererProcess("destroy-global-channel", { channelName: this.name });
        }
    }

    handleGetResult(secondsSinceEpoch: number, nanoSeconds: number, enumChoices: string[], value: type_IaValue, isEmptyTextArray = false) {
        this.timeStamp = EpicsDate.fromEpicsTimeMs(secondsSinceEpoch * 1000 + nanoSeconds / 1000000);
        this.enumChoices = enumChoices;
        this.value = value;
        this.isEmptyTextArray = isEmptyTextArray;
        this.state = ChannelState.CONNECTED;
    }

    handleMonitorResult = this.handleGetResult;

    /** @throws when a text does not fit the present value */
    parseInput(input: type_IaValue, { isHexadecimal }: type_inputOptions = {}): type_IaValue {
        if (typeof input !== "string") return input;
        return parseInternalInput(input, this.value, this.enumChoices, { isEmptyTextArray: this.isEmptyTextArray, isHexadecimal });
    }

    getValueForDisplay(raw = false): type_IaValue {
        if (!this.isConnected()) return this.name;
        if (!raw && typeof this.value === "number") return this.enumChoices[this.value] ?? this.value;
        return this.value;
    }

    getAccessRight(): Channel_ACCESS_RIGHTS {
        const root = this.manager.getRoot();
        if (root.getWindowState().isEditing()) return Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        return root.getDisplayWindowClient().allowPut() ? Channel_ACCESS_RIGHTS.READ_WRITE : Channel_ACCESS_RIGHTS.READ_ONLY;
    }

    getChannelName() { return this.name; }
    getEnumChoices() { return this.enumChoices; }
    getValue() { return this.value; }
    getTimeStamp() { return this.timeStamp; }
    setState(state: ChannelState) { this.state = state; }
    handleDisconnected() { this.state = ChannelState.NOT_CONNECTED; }
    needsMetadata() { return !this.isConnected(); }
    isConnected() { return this.state === ChannelState.CONNECTED; }
    getNumerOfStringsUsed() { return this.manager.getRoot().getWindowState().isEditing() ? 0 : this.enumChoices.length; }
    getAccessRightStr() { return Channel_ACCESS_RIGHTS[this.getAccessRight()]; }

    addWidgetKey(key: string) { this.widgetKeys.add(key); }
    getWidgetKeys() { return this.widgetKeys; }

    getSeverity() { return CA_ALARM_SEVRITY.NO_ALARM; }
    getSeverityStr() { return CA_ALARM_SEVRITY[this.getSeverity()]; }
    getStatus() { return CA_ALARM_STATUS.NO_ALARM; }
    getStatusStr() { return CA_ALARM_STATUS[this.getStatus()]; }
    getServerAddr() { return ""; }
    getUnit() { return ""; }
    getPrecision() { return undefined; }
    getUpperDisplayLimit() { return undefined; }
    getLowerDisplayLimit() { return undefined; }
    getUpperCtrlLimit() { return undefined; }
    getLowerCtrlLimit() { return undefined; }
    getUpperAlarmLimit() { return undefined; }
    getLowerAlarmLimit() { return undefined; }
}
