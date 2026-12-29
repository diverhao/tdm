import { CaChannel } from "./CaChannel";
import { GlbChannel } from "./GlbChannel";
import { LocChannel } from "./LocChannel";
import { PvaChannel } from "./PvaChannel";
import {
    CA_ALARM_SEVRITY, Channel_ACCESS_RIGHTS, channelPrefixes, ChannelSeverity, getChannelProtocol, isDbrValue,
    normalizeChannelName, stringifyChannelData, stripIaDeclaration, type_IaValue, type_pva_value,
} from "../../common/Epics";
import type { Root } from "../helperWidgets/Root/Root";
import type { IpcManagerOnDisplayWindow } from "../windows/DisplayWindow/IpcManagerOnDisplayWindow";
import { ChannelState } from "../global/GlobalVariables";
import { ChannelPropertyGetters } from "./ChannelPropertyGetters";
import { ChannelConnector } from "./ChannelConnector";
import { ChannelCreator } from "./ChannelCreator";
import { encodeText, findCharacterArray } from "./characterText";
import { isPartOfArray } from "./isPartOfArray";
import { ReadWriteIos } from "./ReadWriteIos";
import type { type_inputOptions } from "./type_inputOptions";
import { WrittenWords } from "../../common/WrittenWords";
import { Log } from "../../common/Log";

export type RendererChannel = CaChannel | PvaChannel | LocChannel | GlbChannel;

/** Per-display registry shared by widgets, rules, and utility windows. */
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
    private readonly _channels = new Map<string, RendererChannel>();
    private readonly _ios = ReadWriteIos.getInstance();
    private readonly _connector = new ChannelConnector();
    private readonly _lastWrites = new Map<string, () => void>();
    private readonly _writtenWords = new WeakMap<RendererChannel, WrittenWords>();
    /** Done when the last write to a PV that may have no widget knows the type of the PV, or has failed. */
    private readonly _preparedWrites = new WeakMap<RendererChannel, Promise<boolean>>();
    private readonly _lastWriteIds = new WeakMap<RendererChannel, number>();
    private _lastWriteId = 0;
    private _lastOwnerId = 0;

    private readonly _root: Root;
    private readonly _channelPropertyGetters: ChannelPropertyGetters;
    private readonly _channelCreator: ChannelCreator;

    constructor(root: Root) {
        this._root = root;
        this._channelPropertyGetters = new ChannelPropertyGetters(this);
        this._channelCreator = new ChannelCreator(this);
    }

    // ------------------- channel names and look up -------------------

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
    getChannels = (): Map<string, RendererChannel> => {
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
    getChannel = (channelName: string): RendererChannel | undefined => {
        return this.getChannels().get(channelName);
    }

    /** Resolve a widget name, which may omit its protocol or include an initializer. */
    findChannel(name: string) {
        if (!name) return undefined;
        const key = this.keyFor(name);
        return key ? this.getChannel(key) : undefined;
    }

    /** CA severity and internal .PROC are views of a base PV. */
    keyFor(name: string) {
        if (!name) return undefined;
        if (this._channels.has(name)) return name;
        const expanded = this.expandName(name);
        const key = normalizeChannelName(expanded, this.defaultProtocol(expanded));
        if (key?.startsWith("ca://") && key.endsWith(".SEVR")) return key.slice(0, -5);
        if ((key?.startsWith("loc://") || key?.startsWith("glb://")) && key.endsWith(".PROC")) return key.slice(0, -5);
        return key;
    }

    private keyOf(channel: RendererChannel) {
        return channelPrefixes[channel.protocol] + channel.getChannelName();
    }

    expandName(name: string) {
        if (!name.includes("$")) return name.trim();
        const canvas = this.getRoot().getWidgetsManager().getCanvasWidget();
        return canvas.getAllMacros().apply(name).trim();
    }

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
    getProtocol = (name: string) => getChannelProtocol(name, this.defaultProtocol(name));

    private defaultProtocol(name: string) {
        if (/^(ca|pva|loc|glb):\/\//.test(name.trim())) return undefined;
        return this.getRoot().getDisplayWindowClient().getProfileEntry("EPICS Custom Environment", "Default Protocol");
    }

    /** .SEVR shares the underlying CA monitor but is a read-only view of its alarm. */
    isSeverityView(name: string, channel: RendererChannel) {
        return channel instanceof CaChannel && this.expandName(name).endsWith(".SEVR");
    }

    // ------------------- life cycle of the channels -------------------

    /**
     * Get or create a channel for a widget and register the widget as a user.
     *
     * @see ChannelCreator.createChannel
     */
    createChannel = (channelName: string, widgetKey: string) => {
        return this.getChannelCreator().createChannel(channelName, widgetKey);
    };

    /** Create the channel if necessary, and start its monitor after it has received its metadata. */
    connectChannel(name: string, widgetKey: string) {
        const channel = this.createChannel(name, widgetKey);
        if (channel) this._connector.start(channel);
        return channel;
    }

    /** Register declarations before references, even if a reference occurs first in the TDL. */
    connectAllChannels(widgetKeys?: Iterable<string>) {
        const widgets = this.getRoot().getWidgetsManager();
        const entries: [string, string][] = [];
        for (const key of widgetKeys ?? widgets.getBaseWidgets().keys()) {
            const widget = widgets.getBaseWidget(key);
            if (!widget) continue;
            for (const raw of widget.getChannelNamesLevel3()) {
                const name = this.expandName(raw);
                if (name !== stripIaDeclaration(name)) {
                    this.createChannel(name, key);
                }
                entries.push([name, key]);
            }
        }
        for (const [name, key] of entries) this.connectChannel(name, key);
    }

    /** Read the limits, unit and labels again. The server may have restarted with another database. */
    refreshMetadata(channel: RendererChannel, isServerBack: boolean) {
        this._connector.refresh(channel, isServerBack);
    }

    /**
     * Repeat what was lost while the window had no connection to the main process.
     *
     * Requests and their replies are gone, and the metadata has no timeout, so a channel would wait for ever.
     * The main process keeps the subscriptions of the window and sends the present values by itself. Meanwhile a server
     * may have restarted with other types, units and states, so what is known about its PVs does not count any more.
     */
    handleIpcReconnected() {
        this._ios.rejectAllIos();
        for (const channel of this._channels.values()) {
            if (channel instanceof CaChannel || channel instanceof PvaChannel) channel.handleDisconnected();
        }
        this._connector.restart();
    }

    /** The window gets no values from the main process any more, so nobody knows the present ones of its PVs. */
    handleIpcLost() {
        const widgets = this.getRoot().getWidgetsManager();
        const hasScript = Boolean(widgets.getCanvasWidget().getScript());
        for (const channel of this._channels.values()) {
            // only this page and the script of the display write to a local PV
            if (!channel.isConnected() || (channel instanceof LocChannel && !hasScript)) continue;
            channel.handleDisconnected();
            for (const key of channel.getWidgetKeys()) {
                const widget = widgets.getBaseWidget(key);
                if (widget === undefined) continue;
                widget.handleChannelDisconnected();
                widgets.markForRedraw(key);
            }
        }
        this.getRoot().flushWidgets(["GroupSelection2"]);
    }

    /**
     * Release a widget's use of a channel and remove it when no users remain.
     *
     * @see ChannelCreator.destroyChannel
     */
    destroyChannel = (channelName: string, widgetKey: string) => {
        return this.getChannelCreator().destroyChannel(channelName, widgetKey);
    };

    /** Return true precisely once, when the last widget releases this channel. */
    release(channel: RendererChannel, widgetKey: string): boolean {
        const key = this.keyOf(channel);
        if (this.getChannel(key) !== channel || !channel.getWidgetKeys().delete(widgetKey)) return false;
        if (channel.getWidgetKeys().size !== 0) return false;
        this._channels.delete(key);
        this._connector.stop(channel);
        this._ios.rejectChannelIos(channel);
        channel.setState(ChannelState.NOT_CONNECTED);
        return true;
    }

    destroyWidgetChannels(widgetKey: string) {
        this.finishLastWrite(widgetKey);
        for (const channel of this._channels.values()) {
            if (channel.getWidgetKeys().has(widgetKey)) channel.destroy(widgetKey);
        }
    }

    destroyAllChannels() {
        this.finishLastWrites();
        for (const channel of this._channels.values()) {
            for (const key of channel.getWidgetKeys()) channel.destroy(key);
        }
    }

    /**
     * Register what a widget must still write before its channels are released, for example the release value of
     * a push button that is held down. The widget clears it with undefined when the write is done.
     */
    setLastWrite(widgetKey: string, write: (() => void) | undefined) {
        if (write) this._lastWrites.set(widgetKey, write);
        else this._lastWrites.delete(widgetKey);
    }

    /**
     * Tell the main process what to write if this page loses its connection, or goes away, while a push button is held
     * down. Call {@link releasePushButton} when the page has written the release value itself.
     *
     * @param change by default the value is for the whole PV, otherwise only for this bit
     */
    holdPushButton(widgetKey: string, name: string, releaseValue: type_IaValue, change: { bit?: number, signedSize?: number } = {}) {
        const channel = this.findChannel(name);
        if (!channel || ((channel instanceof LocChannel || channel instanceof GlbChannel) && this.isProcessField(name))) return;
        try {
            const value = change.bit === undefined ? channel.parseInput(releaseValue) : releaseValue;
            this.getIpc().sendFromRendererProcess("push-button-held", {
                widgetKey,
                channelName: this.keyOf(channel),
                value,
                valuePvRequest: channel instanceof PvaChannel ? channel.getValuePvRequest() : undefined,
                stateName: change.bit === undefined && typeof value === "number" ? channel.getEnumChoices()[value] : undefined,
                ...change,
            });
        } catch (error) {
            // then the page cannot write it either
            Log.error("There is no release value for", name, String(error));
        }
    }

    releasePushButton(widgetKey: string) {
        this.getIpc().sendFromRendererProcess("push-button-released", { widgetKey });
    }

    /** Do all these writes now, because the display goes away. */
    finishLastWrites() {
        for (const widgetKey of [...this._lastWrites.keys()]) this.finishLastWrite(widgetKey);
    }

    private finishLastWrite(widgetKey: string) {
        try {
            this._lastWrites.get(widgetKey)?.();
        } catch (error) {
            Log.error("Failed to do the last write of", widgetKey, error);
        }
    }

    // ------------------ requests to the main process ------------------

    getIpc = () => this.getRoot().getDisplayWindowClient().getIpcManager();

    async request<T>(channel: RendererChannel, timeout: number,
        send: (ipc: IpcManagerOnDisplayWindow, ioId: number) => void): Promise<T | undefined> {
        if (this.getChannel(this.keyOf(channel)) !== channel) return undefined;
        const id = this._ios.addIo(channel, timeout);
        const pending = this._ios.getIoPromise<T>(id);
        try {
            send(this.getIpc(), id);
            return await pending;
        } catch (error) {
            this._ios.rejectIo(id, String(error));
            return undefined;
        }
    }

    /** Return only the exact owner of a pending operation, even after a TDL reload. */
    channelForReply(name: string, id?: number) {
        const channel = this.getChannel(name);
        if (channel && (id === undefined || this._ios.belongsTo(id, channel))) return channel;
        return undefined;
    }

    finishRequest(id: number | undefined, result: unknown) {
        if (id !== undefined) this._ios.resolveIo(id, result);
    }

    // ------------------------- read and write -------------------------

    /** Read a value once. For an enum it is the index of the state, over CA and over PVA. */
    async readChannel(name: string, widgetKey: string, timeout = 1) {
        const owner = this.oneShotOwner(widgetKey, "read");
        const channel = this.createChannel(name, owner);
        if (!channel) return undefined;
        try {
            if (channel instanceof CaChannel && this.isSeverityView(name, channel)) {
                return (await channel.get(timeout))?.severity;
            }
            if ((channel instanceof LocChannel || channel instanceof GlbChannel) && channel.needsMetadata()) {
                // it may not exist yet, only this request has the initial value and the choices in its name
                await channel.getMeta(timeout);
            }
            let sample = await channel.get(timeout);
            if (channel instanceof PvaChannel && sample !== undefined) {
                // A GET returns data rooted at the PV, even for a field request.
                sample = channel.getPvaFieldData("", sample);
            }
            const value = sample !== null && typeof sample === "object" && "value" in sample ? sample.value : sample;
            // the value of a PVA enum is a structure
            const isEnum = value !== null && typeof value === "object" && "index" in value && "choices" in value;
            return isEnum ? value.index : value;
        } finally {
            channel.destroy(owner);
        }
    }

    /**
     * Write the value that an operator chose. Nothing is written if it does not fit the PV.
     *
     * The type of the value matters for an enum: a number is the index of a state, this is what buttons and menus
     * pass. A text was typed or configured by a person, it is looked up in the labels first.
     *
     * @returns whether the write was sent
     */
    put(name: string, value: type_IaValue, options: type_inputOptions = {}): Promise<boolean> {
        const channel = this.findChannel(name);
        if (!channel || this.isSeverityView(name, channel) || !this.getRoot().getDisplayWindowClient().allowPut()) return Promise.resolve(false);
        this.startWrite(channel);
        const isInternal = channel instanceof LocChannel || channel instanceof GlbChannel;
        if (isInternal && this.isProcessField(name)) return channel.put(value, true);
        const writtenWords = this._writtenWords.get(channel) ?? new WrittenWords();
        this._writtenWords.set(channel, writtenWords);
        const word = writtenWords.add(this.findWrittenNumber(channel, value, options));
        return (isInternal ? channel.put(value, false, options) : channel.put(value, options)).then(isSent => {
            if (!isSent) writtenWords.removeWord(word);
            return isSent;
        });
    }

    /** The number that a PV gets from an input, also from a text. Undefined if it gets something else or nothing. */
    private findWrittenNumber(channel: RendererChannel, input: type_IaValue, options: type_inputOptions): number | undefined {
        if (Array.isArray(input)) return undefined;
        try {
            const value = channel.parseInput(input, options);
            // the widgets see a boolean as 0 or 1
            return typeof value === "number" || typeof value === "boolean" ? Number(value) : undefined;
        } catch {
            return undefined;
        }
    }

    /** A write to the .PROC of an internal PV sends its value again, the written one does not matter. */
    private isProcessField(name: string) {
        return stripIaDeclaration(this.expandName(name)).endsWith(".PROC");
    }

    /**
     * Why {@link put} would refuse an input that does not fit the PV, as a part of a message to the user.
     *
     * @returns undefined if the input fits, or if this is not known because the PV is away
     */
    findInputProblem(name: string, input: type_IaValue, options: type_inputOptions = {}): string | undefined {
        const channel = this.findChannel(name);
        if (!channel?.isConnected() || this.isSeverityView(name, channel)) return undefined;
        const isInternal = channel instanceof LocChannel || channel instanceof GlbChannel;
        if (isInternal && this.isProcessField(name)) return undefined;
        if (isPartOfArray(this.expandName(name))) return "it is a part of an array, a write would replace the whole array";
        try {
            channel.parseInput(input, options);
            return undefined;
        } catch (error) {
            return error instanceof Error ? error.message : String(error);
        }
    }

    /**
     * Why a control for one value must not write to a PV: an array would lose all its elements.
     *
     * @returns undefined if the PV has one value, or if the input is an array, too, for example "1, 2"
     */
    findArrayProblem(name: string, input: type_IaValue): string | undefined {
        const value = this.getWidgetValue(name, true);
        const isOneValue = Array.isArray(input) ? input.length === 1 : !String(input).includes(",");
        return isOneValue && Array.isArray(value) && value.length > 1
            ? `it has ${value.length} elements, this would replace all of them by one value`
            : undefined;
    }

    /**
     * The number that this window has just written to a PV, until the PV answers. It is undefined if there is none,
     * then the value of the PV is right.
     */
    getWrittenWord(name: string): number | undefined {
        const channel = this.findChannel(name);
        return channel && this._writtenWords.get(channel)?.get();
    }

    /** A new value of a PV has arrived. */
    handleNewValue(channel: RendererChannel) {
        this._writtenWords.get(channel)?.handleNewValue(channel.getValueForDisplay(true));
    }

    /**
     * Write a text that a widget shows as text. An array of characters gets its bytes and a final 0, for any other
     * PV this is the same as {@link put}.
     *
     * @returns why the text does not fit the PV, or undefined. Nothing is written if it does not fit.
     */
    async putText(name: string, text: string): Promise<string | undefined> {
        const channel = this.findChannel(name);
        const characterArray = channel && findCharacterArray(channel);
        if (!channel || !characterArray) return this.write(name, text);
        const writeId = this.startWrite(channel);
        const characters = encodeText(text, characterArray.isSigned);
        const size = characterArray.size ?? await this.readArraySize(channel, characters.length);
        // the size may have come late: another write was newer, or the PV was replaced by another one with its name
        if (this.findChannel(name) !== channel) return "the PV is not connected";
        if (this._lastWriteIds.get(channel) !== writeId) return undefined;
        if (characters.length > size) {
            return `the text has ${characters.length - 1} bytes, but the PV has space for ${size - 1}`;
        }
        const padding = characterArray.isFixedSize ? Array<number>(size - characters.length).fill(0) : [];
        return this.write(name, [...characters, ...padding]);
    }

    /**
     * Write a value like {@link put}.
     *
     * @returns why nothing was written, as a part of a message to the user, or undefined
     */
    async write(name: string, value: type_IaValue, options: type_inputOptions = {}): Promise<string | undefined> {
        const problem = this.findInputProblem(name, value, options);
        if (problem !== undefined) return problem;
        const wasConnected = this.findChannel(name)?.isConnected();
        if (await this.put(name, value, options)) return undefined;
        if (this.findChannel(name)?.isConnected()) return "the PV did not accept the value or did not answer";
        return wasConnected ? "the connection was lost before the answer came, the value may have been written" : "the PV is not connected";
    }

    private startWrite(channel: RendererChannel): number {
        this._lastWriteIds.set(channel, ++this._lastWriteId);
        return this._lastWriteId;
    }

    /**
     * The size of an array whose PVA type has no limit. An IOC cuts what is too long without an error, and only
     * the record tells its size. It is not read when the present value has already the needed size.
     */
    private async readArraySize(channel: RendererChannel, neededSize: number): Promise<number> {
        const value = channel.getValue();
        const recordName = /^([^./{]+)(\.VAL)?(\/value)?$/.exec(channel.getChannelName())?.[1];
        if (recordName === undefined || (Array.isArray(value) && value.length >= neededSize)) return Infinity;
        const size = await this.readChannel(`${channelPrefixes[channel.protocol]}${recordName}.NELM`, "array size");
        return typeof size === "number" ? size : Infinity;
    }

    /**
     * Whether the IOC also sends the link and text fields of a record as arrays of characters, with a `$` after the
     * name of the field. A CA string ends after 39 characters, but not every CA server knows another way.
     *
     * @param recordName name of a CA record with its prefix
     * @param timeout in seconds. Without an answer until then the IOC counts as one that does not know them.
     */
    async hasFullTextFields(recordName: string, widgetKey: string, timeout?: number): Promise<boolean> {
        return Array.isArray(await this.readChannel(`${recordName}.NAME$`, widgetKey, timeout));
    }

    /**
     * Write to a PV that may have no widget in this display. Connect to it for the write if necessary.
     *
     * @param findCancelReason why the write must not be sent any more, asked right before it is sent
     * @returns why the PV cannot be written, or undefined if the write was sent
     */
    async writeOnce(name: string, value: type_IaValue, widgetKey: string, timeout = 3, findCancelReason = (): string | undefined => undefined): Promise<string | undefined> {
        const owner = this.oneShotOwner(widgetKey, "write");
        const channel = this.createChannel(name, owner);
        if (!channel) return "it is not a valid PV name";
        try {
            if (!await this.prepareWrite(channel, timeout)) return "the PV is not connected";
            const cancelReason = findCancelReason();
            if (cancelReason !== undefined) return cancelReason;
            const accessRight = channel.getAccessRight();
            if (accessRight === Channel_ACCESS_RIGHTS.READ_ONLY || accessRight === Channel_ACCESS_RIGHTS.NO_ACCESS
                || this.isSeverityView(name, channel)) {
                return "the PV is read-only";
            }
            const problem = this.findInputProblem(name, value);
            if (problem !== undefined) return `the PV did not accept the value: ${problem}`;
            return await this.put(name, value) ? undefined : "the PV did not accept the value or did not answer";
        } finally {
            channel.destroy(owner);
        }
    }

    /**
     * Write the text of a terminal command and return the value that the PV has afterwards.
     *
     * @param isCancelled whether the user does not want the write any more, asked right before it is sent
     */
    async writeAndReadChannel(name: string, input: string, widgetKey: string, isCancelled = () => false, timeout = 1) {
        const owner = this.oneShotOwner(widgetKey, "write");
        const channel = this.createChannel(name, owner);
        if (!channel) return undefined;
        try {
            if (!await this.prepareWrite(channel, timeout) || isCancelled() || !await this.put(name, input)) return undefined;
            // a PV that was away meanwhile keeps its old value until its metadata is read again
            if (await channel.get(timeout) === undefined || !channel.isConnected()) return undefined;
            return channel.getValue();
        } finally {
            channel.destroy(owner);
        }
    }

    /**
     * Learn what is needed to turn an input into the value to write. Each write has its own request and time limit, but
     * it waits for the earlier ones, too: if it overtook them, the PV would keep an older value.
     */
    private prepareWrite(channel: RendererChannel, timeout: number): Promise<boolean> {
        const earlierWrite = this._preparedWrites.get(channel);
        const isTypeKnown = this.learnType(channel, timeout);
        const isPrepared = (async () => {
            await earlierWrite;
            return isTypeKnown;
        })();
        this._preparedWrites.set(channel, isPrepared);
        return isPrepared;
    }

    private async learnType(channel: RendererChannel, timeout: number): Promise<boolean> {
        // a channel that was only read is connected, but its type is not known
        if (channel.needsMetadata() && !await channel.getMeta(timeout)) return false;
        // The choices of a PVA enum are a part of its data, not of its type.
        const needsChoices = channel instanceof PvaChannel && channel.isEnum() && channel.getEnumChoices().length === 0;
        return !needsChoices || await channel.get(timeout) !== undefined;
    }

    /** One-shot requests use a separate owner so they cannot remove an existing monitor. */
    private oneShotOwner(widgetKey: string, operation: "read" | "write") {
        return `${widgetKey}:${operation}:${this._lastOwnerId++}`;
    }

    // --------------------- values for the widgets ---------------------

    /**
     * The value for ordinary display widgets, which know numbers, texts and arrays of these. Other PVA values are
     * converted. NaN and Infinity are returned as they are.
     */
    getWidgetValue(name: string, raw = false): type_IaValue | undefined {
        if (this.getRoot().getWindowState().isEditing()) return name;
        const channel = this.findChannel(name);
        if (!channel?.isConnected()) return undefined;
        if (this.isSeverityView(name, channel)) return channel.getSeverity();
        if (!(channel instanceof PvaChannel)) return channel.getValueForDisplay(raw);
        const value = channel.getValueForDisplay(raw);
        if (value === undefined || isDbrValue(value)) return value;
        if (typeof value === "boolean") return Number(value);
        if (typeof value === "bigint") return value.toString();
        if (Array.isArray(value)) {
            return value.every(element => typeof element === "boolean") ? value.map(Number) : value.map(String);
        }
        return stringifyChannelData(value, { nonFinite: "null" });
    }

    /**
     * The value for a rule of a .bob file that compares texts: the name of a state, never its number. It is undefined as
     * long as the name is not known. Before its metadata arrives a CA channel does not even know whether it has states.
     */
    getStateText(name: string): type_IaValue | undefined {
        const channel = this.findChannel(name);
        const value = this.getWidgetValue(name);
        if (!channel?.isConnected() || typeof value !== "number") return value;
        // Phoebus reads the field .SEVR itself, which has these states
        if (this.isSeverityView(name, channel)) return CA_ALARM_SEVRITY[value];
        // getWidgetValue() makes 1 and 0 of it
        if (channel instanceof PvaChannel && typeof channel.getValue() === "boolean") return `${channel.getValue()}`;
        const hasStates = channel instanceof PvaChannel ? channel.isEnum() : channel.getEnumChoices().length > 0;
        return hasStates || channel.needsMetadata() ? undefined : value;
    }

    getWidgetSeverity(name: string): ChannelSeverity {
        if (this.getRoot().getWindowState().isEditing()) return ChannelSeverity.NO_ALARM;
        const channel = this.findChannel(name);
        if (!channel?.isConnected()) return ChannelSeverity.NOT_CONNECTED;
        const severity = channel.getSeverity();
        return severity > 3 ? ChannelSeverity.INVALID : Number(severity);
    }

    /** A PVA channel knows its type before its first value, also after its server was away. */
    isWithoutSample(name: string): boolean {
        const channel = this.findChannel(name);
        return channel instanceof PvaChannel && channel.isConnected() && channel.hasNoSample();
    }

    /**
     * Whether a plot has no data of a connected PV yet, or still the old one after a reconnection. It draws only samples,
     * while the other widgets also use the value that a CA channel gets together with its metadata.
     */
    isWaitingForSample(name: string): boolean {
        const channel = this.findChannel(name);
        return this.isWithoutSample(name) || (channel instanceof CaChannel && channel.isConnected() && !channel.hasMonitorData());
    }

    /** Copy data for the PV table without adding UI fields to a live channel cache. */
    getSnapshot(name: string) {
        const channel = this.findChannel(name);
        if (!channel?.isConnected()) return undefined;
        if (channel instanceof CaChannel) {
            const data = { ...channel.getDbrData() };
            if (this.isSeverityView(name, channel)) data.value = channel.getSeverity();
            return data;
        }
        if (channel instanceof PvaChannel) {
            const data = channel.getPvaFieldData();
            return data && typeof data === "object" && !Array.isArray(data) ? { ...data } : { value: data };
        }
        const ms = channel.getTimeStamp().getEpicsTimeMs();
        return {
            value: channel.getValue(), enumChoices: channel.getEnumChoices(),
            secondsSinceEpoch: Math.floor(ms / 1000), nanoSeconds: (ms % 1000) * 1e6,
        };
    }

    // --------------------- copy to the clipboard ---------------------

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
        const widget = this.getRoot().getWidgetsManager().getBaseWidget(widgetKey);
        if (widget) {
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

        const widget = this.getRoot().getWidgetsManager().getBaseWidget(widgetKey);
        if (widget) {
            const channelNames = widget.getChannelNames();
            await this.copyValues(channelNames);
        } else {
            Log.error("Failed to copy channel values: no base widget with key", widgetKey);
        }
    };

    copyAllChannelNames = async () => {
        try {
            await navigator.clipboard.writeText(JSON.stringify([...this.getChannels().keys()], null, 4));
        } catch (error) {
            Log.error("Failed to copy channel names", error);
        }
    };

    copyAllChannelValues = () => this.copyValues(this.getChannels().keys());

    private async copyValues(names: Iterable<string>) {
        const result: Record<string, type_pva_value> = {};
        for (const name of names) {
            const channel = this.findChannel(name);
            if (!channel?.isConnected()) continue;
            const value = this.isSeverityView(name, channel) ? channel.getSeverity() : channel.getValue();
            if (value !== undefined) result[name] = value;
        }
        try {
            await navigator.clipboard.writeText(stringifyChannelData(result, { space: 4, nonFinite: "null" }));
        } catch (error) {
            Log.error("Failed to copy channel values", error);
        }
    }

    // -------------------- properties of a channel --------------------

    /**
     * Return the channel's access rights, or `undefined` if the channel is missing.
     *
     * @see ChannelPropertyGetters.getAccessRight
     */
    getAccessRight = (channelName: string) => {
        return this.getChannelPropertyGetters().getAccessRight(channelName);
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
     * Return the channel's engineering units.
     *
     * @see ChannelPropertyGetters.getUnit
     */
    getUnit = (channelName: string) => {
        return this.getChannelPropertyGetters().getUnit(channelName);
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
     * Return a PVA field's data at a path relative to the channel's PV request.
     *
     * @see ChannelPropertyGetters.getPvaFieldData
     */
    getPvaFieldData = (channelName: string, subPvRequest: string = "") => {
        return this.getChannelPropertyGetters().getPvaFieldData(channelName, subPvRequest);
    };

    /**
     * Return the raw channel value without display formatting.
     *
     * @see ChannelPropertyGetters.getValue
     */
    getValue = (channelName: string) => {
        return this.getChannelPropertyGetters().getValue(channelName);
    };

    // ---------------------------- getters ----------------------------

    getRoot = (): Root => {
        return this._root;
    };

    getChannelCreator = (): ChannelCreator => {
        return this._channelCreator;
    };

    getChannelPropertyGetters = (): ChannelPropertyGetters => {
        return this._channelPropertyGetters;
    };
}
