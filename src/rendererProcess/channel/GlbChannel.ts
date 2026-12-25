import { CA_ALARM_SEVRITY, CA_ALARM_STATUS, Channel_ACCESS_RIGHTS, ChannelProtocol } from "../../common/Epics";
import type { type_IaValue, type_global_channel_data } from "../../common/Epics";
import { EpicsDate } from "../../common/EpicsDate";
import type { type_iaChannelInfo } from "../../common/GlobalVariables";
import { Log } from "../../common/Log";
import { ChannelState } from "../global/GlobalVariables";
import type { ChannelsManager } from "./ChannelsManager";
import { parseInternalInput } from "./parseInternalInput";
import { IO_TYPE } from "./ReadWriteIos";

/** An internal variable shared by displays in the same main process. */
export class GlbChannel {
    readonly protocol = ChannelProtocol.GLB;
    private readonly name: string;
    private readonly widgetKeys = new Set<string>();
    private value: type_IaValue;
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
        return this.manager.request<boolean>(this, IO_TYPE.READ, timeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("global-channel-get-meta", {
                channelName: this.name, ioId, initialValue: this.value, enumChoices: this.enumChoices,
            });
        });
    }

    get(timeout = 1) {
        return this.manager.request<type_global_channel_data>(this, IO_TYPE.READ, timeout, (ipc, ioId) => {
            ipc.sendFromRendererProcess("global-channel-get", { channelName: this.name, ioId });
        });
    }

    async put(input: type_IaValue, process = false): Promise<boolean> {
        try {
            const value = !process && typeof input === "string" ? this.parseInput(input) : input;
            return await this.manager.request<boolean>(this, IO_TYPE.WRITE, 1, (ipc, ioId) => {
                ipc.sendFromRendererProcess("global-channel-put", { channelName: this.name, ioId, value, process });
            }) ?? false;
        } catch (error) {
            Log.error(error);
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

    handleGetResult(secondsSinceEpoch: number, nanoSeconds: number, enumChoices: string[], value: type_IaValue) {
        this.timeStamp = EpicsDate.fromEpicsTimeMs(secondsSinceEpoch * 1000 + nanoSeconds / 1000000);
        this.enumChoices = enumChoices;
        this.value = value;
        this.state = ChannelState.CONNECTED;
    }

    handleMonitorResult = this.handleGetResult;

    parseInput(text: string) {
        return parseInternalInput(text, this.value, this.enumChoices);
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

    getDisplayWindowId() { return this.manager.getRoot().getDisplayWindowClient().getWindowId(); }
    getChannelsManager() { return this.manager; }
    getChannelName() { return this.name; }
    getEnumChoices() { return this.enumChoices; }
    setEnumChoices(choices: string[]) { this.enumChoices = choices; }
    getValue() { return this.value; }
    setValue(value: type_IaValue) { this.value = value; }
    getTimeStamp() { return this.timeStamp; }
    setTimeStamp(stamp: EpicsDate) { this.timeStamp = stamp; }
    getState() { return this.state; }
    setState(state: ChannelState) { this.state = state; }
    isConnected() { return this.state === ChannelState.CONNECTED; }
    isEnumType() { return this.enumChoices.length > 0; }
    getNumerOfStringsUsed() { return this.manager.getRoot().getWindowState().isEditing() ? 0 : this.enumChoices.length; }
    getAccessRightStr() { return Channel_ACCESS_RIGHTS[this.getAccessRight()]; }

    addWidgetKey(key: string) { this.widgetKeys.add(key); }
    removeWidgetKey(key: string) { this.widgetKeys.delete(key); }
    emptyWidgetKeys() { this.widgetKeys.clear(); }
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
    getUpperWarningLimit() { return undefined; }
    getLowerWarningLimit() { return undefined; }
    getUpperCtrlLimit() { return undefined; }
    getLowerCtrlLimit() { return undefined; }
    getUpperAlarmLimit() { return undefined; }
    getLowerAlarmLimit() { return undefined; }
}
