import { ChannelBatch, ChannelSample, verifyDbrData } from "../../../common/Epics";
import { PvaChannel } from "../../channel/PvaChannel";
import type { RendererChannel } from "../../channel/ChannelsManager";
import { g_widgets1 } from "../../global/GlobalVariables";
import { Log } from "../../../common/Log";
import { DataViewerPlot } from "./DataViewerPlot";
import { defaultDataViewerYAxis, type_DataViewer_yAxis } from "../../../common/types/type_widget_tdl";
import { calcTimeMs, EpicsDate, epicsUnixDt } from "../../../common/EpicsDate";
import { archiveLimit, findArchivedSamples, mergeArchiveData } from "./traceData";

/** The lines get a gap when nothing was added to them for this time [ms], for example while the computer was asleep. */
const minPause = 3 * 60 * 1000;

/** After a pause the samples that were sent before it arrive within this time [ms]. */
const oldSamplesTime = 2000;

const isSameTime = (request: type_archiveRequest, startTime: number, endTime: number) => {
    return request.startTime === startTime && request.endTime === endTime;
};

/** Compare the server's full timestamps. Even the microseconds kept by the plot can coincide. */
const sameAcquisition = (channel: RendererChannel, read: ChannelSample, sample: ChannelSample): boolean => {
    if (channel instanceof PvaChannel) {
        const first = channel.getPvaFieldData("timeStamp", read);
        const next = channel.getPvaFieldData("timeStamp", sample);
        const alarm = channel.getPvaFieldData("alarm", read);
        const nextAlarm = channel.getPvaFieldData("alarm", sample);
        return typeof first?.secondsPastEpoch === "number" && first.secondsPastEpoch !== 0 && typeof first.nanoseconds === "number"
            && first.secondsPastEpoch === next?.secondsPastEpoch && first.nanoseconds === next.nanoseconds && first.userTag === next.userTag
            && alarm?.severity === nextAlarm?.severity && alarm?.status === nextAlarm?.status;
    }
    return verifyDbrData(read) && verifyDbrData(sample)
        && typeof read.secondsSinceEpoch === "number" && read.secondsSinceEpoch !== 0 && typeof read.nanoSeconds === "number"
        && read.secondsSinceEpoch === sample.secondsSinceEpoch && read.nanoSeconds === sample.nanoSeconds
        && read.severity === sample.severity && read.status === sample.status && Object.is(read.value, sample.value);
};

/** A time range that a trace was asked for from the archive, in ms since the UNIX epoch. */
type type_archiveRequest = {
    startTime: number;
    endTime: number;
    // The times of the first and the last sample of its replies. Between them the trace has only samples of this request
    // and of newer ones.
    answered: [number, number][];
};

/** The samples of the traces of a DataViewerPlot: live data, archived data and the export. See traceData.ts for how they are stored. */
export class DataViewerPlotDataHelper {
    _plot: DataViewerPlot;

    // Index of the first live point of each trace that has live samples. The points before it are archived samples.
    private readonly _liveBegins = new WeakMap<type_DataViewer_yAxis, number>();

    // The last requests for archived samples of each trace, the newest one at the end
    private readonly _archiveRequests = new WeakMap<type_DataViewer_yAxis, type_archiveRequest[]>();

    // The traces that end with a gap, because their PV is not connected.
    private readonly _gaps = new WeakSet<type_DataViewer_yAxis>();

    // The traces whose samples are older than the last gap, although they arrive after it.
    private readonly _lateClocks = new WeakSet<type_DataViewer_yAxis>();

    // The traces that have a gap only because samples are missing. Their PV is connected, so it does not send the last one again.
    private readonly _missingSamples = new WeakSet<type_DataViewer_yAxis>();

    // The newest live sample of each trace as its PV sent it. Its point on the line can have another time, see addSamples(),
    // and a 64-bit integer that does not fit into a number is a text here.
    private readonly _lastSamples = new WeakMap<type_DataViewer_yAxis, [number, number | string]>();

    // Only traces with large integers need this sparse array. It follows the live samples (including
    // gaps), so inserting archived points never moves the exact values relative to the live data.
    private readonly _exactValues = new WeakMap<type_DataViewer_yAxis, string[]>();

    // A GET that arrived before the first monitor notification for this trace.
    private readonly _initialReads = new WeakMap<type_DataViewer_yAxis, ChannelSample>();

    // The time stamp of the newest sample of each PVA trace.
    private readonly _pvaTimeStamps = new WeakMap<type_DataViewer_yAxis, Record<string, unknown>>();

    // When the lines were extended or got samples last. Date.now() also counts the time while the computer is asleep,
    // performance.now() does not.
    private _lastUpdateTime = Infinity;

    // The end of a pause, until the samples that were sent before it have arrived.
    private _pauseEnd: number | undefined = undefined;

    constructor(plot: DataViewerPlot) {
        this._plot = plot;
    }

    getPlot = () => {
        return this._plot;
    };

    // ---------------------- ends of the lines -------------------------------

    /** Forget all samples of a trace. */
    clearData = (yAxis: type_DataViewer_yAxis) => {
        yAxis["xData"] = [];
        yAxis["yData"] = [];
        this._liveBegins.delete(yAxis);
        this._archiveRequests.delete(yAxis);
        this._gaps.delete(yAxis);
        this._lateClocks.delete(yAxis);
        this._missingSamples.delete(yAxis);
        this._pvaTimeStamps.delete(yAxis);
        this._lastSamples.delete(yAxis);
        this._exactValues.delete(yAxis);
        this._initialReads.delete(yAxis);
    };

    /**
     * Let the last value of each trace reach the present time. An archived value is known only until the end of the time
     * that the archive was asked for.
     */
    extendLines = () => {
        this.checkPause();
        const now = Date.now();
        for (const yAxis of this.getPlot().yAxes) {
            const { xData } = yAxis;
            if (xData.length > 1 && (this._liveBegins.has(yAxis) || this._gaps.has(yAxis))) {
                xData[xData.length - 1] = now;
            }
        }
    };

    /**
     * Nobody knows the values during a pause, so all lines get a gap. A clock that was set forward looks the same, there
     * are no values for this time either. A constant PV sends no sample after the pause, its present value is read.
     *
     * @returns whether the traces can get new samples. The first ones after a pause can be from the time before it, they
     * would draw a line over the whole pause.
     */
    private checkPause = (): boolean => {
        const plot = this.getPlot();
        const now = Date.now();
        const pause = now - this._lastUpdateTime;
        this._lastUpdateTime = now;
        const isPause = pause > Math.max(minPause, 5 * plot.getMainWidget().calcUpdatePeriod());
        if (isPause && plot.yAxes.some(({ xData }) => xData.length > 0)) {
            plot.yAxes.forEach(this.beginGap);
            this._pauseEnd = now;
        } else if (this._pauseEnd !== undefined && Math.abs(now - this._pauseEnd) > oldSamplesTime) {
            this._pauseEnd = undefined;
            plot.yAxes.forEach(yAxis => void this.addPresentSample(yAxis));
        }
        return this._pauseEnd === undefined;
    };

    /**
     * End the line of each trace whose PV is not connected. Its value is not known until the next sample, so that the
     * trace gets the value NaN, which the plot shows as a gap.
     */
    beginGaps = () => {
        const channelNames = this.getPlot().getChannelNames();
        const channelsManager = g_widgets1.getChannelsManager();
        this.getPlot().yAxes.forEach((yAxis, index) => {
            if (!channelsManager.findChannel(channelNames[index])?.isConnected()) {
                this.beginGap(yAxis);
            }
        });
    };

    /**
     * Samples were lost, so the line must not go on from the last one to the next one. Only a sample right after a gap
     * keeps its line: nobody would see a single one between two gaps, and on a slow line there would be no others.
     */
    private beginGapAfterLastSample = (yAxis: type_DataViewer_yAxis) => {
        const { xData, yData } = yAxis;
        if (Number.isNaN(yData[yData.length - 3]) && !this._gaps.has(yAxis)) {
            return;
        }
        if (xData.length > 1 && !this._gaps.has(yAxis)) {
            xData[xData.length - 1] = xData[xData.length - 2];
            this._missingSamples.add(yAxis);
        }
        this.beginGap(yAxis);
    };

    private beginGap = (yAxis: type_DataViewer_yAxis) => {
        const { xData, yData } = yAxis;
        if (xData.length < 2 || this._gaps.has(yAxis)) {
            return;
        }
        // An archive that ends in a reported gap needs no extra marker at the request end.
        if (!this._liveBegins.has(yAxis) && Number.isNaN(yData[yData.length - 1])) {
            return;
        }
        // the last point stays at its time as the end of the line
        const time = xData[xData.length - 1];
        xData.push(time, time);
        yData.push(NaN, NaN);
        this._gaps.add(yAxis);
        this._initialReads.delete(yAxis);
    };

    /** Invoked when a PV of the plot was disconnected. Its value was known until now. */
    handleChannelDisconnected = () => {
        this.extendLines();
        this.beginGaps();
    };

    /** Time and value of the newest sample of a trace. A gap at the end is not a sample. */
    findLastSample = (yAxis: type_DataViewer_yAxis): [number, number | string] | undefined => {
        const lastSample = this._lastSamples.get(yAxis);
        if (lastSample !== undefined) {
            return lastSample;
        }
        const { xData, yData } = yAxis;
        // the last point only extends the line, a gap has two more points
        const index = xData.length - (this._gaps.has(yAxis) ? 4 : 2);
        return index < 0 ? undefined : [xData[index], yData[index]];
    };

    // ---------------------- archived data -------------------------------

    /**
     * Ask for the archived data of the visible time range. A PV that is plotted more than once is asked for once.
     */
    fetchArchiveData = () => {
        const plot = this.getPlot();
        const startTime = plot.xAxis["valMin"];
        const channelNames = plot.getChannelNames();

        const endTimes = new Map<string, number>();
        plot.yAxes.forEach((yAxis, index) => {
            const channelName = channelNames[index];
            if (!channelName) {
                return;
            }
            // The archive data must be earlier than the live data. The plot can also show the future, which no archive knows:
            // its last value counts until the end of the requested time.
            const endTime = Math.min(plot.xAxis["valMax"], Date.now(), this.findFirstLiveTime(yAxis));
            endTimes.set(channelName, Math.max(endTime, endTimes.get(channelName) ?? -Infinity));
        });

        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        for (const [channelName, endTime] of endTimes) {
            if (endTime > startTime) {
                plot.yAxes.filter((_, index) => channelNames[index] === channelName)
                    .forEach(yAxis => this.addArchiveRequest(yAxis, startTime, endTime));
                Log.info("requesting archive data from", new Date(startTime).toLocaleString(), "to", new Date(endTime).toLocaleString());
                displayWindowClient.getIpcManager().sendFromRendererProcess("request-archive-data", {
                    displayWindowId: displayWindowClient.getWindowId(),
                    widgetKey: plot.getMainWidget().getWidgetKey(),
                    channelName: channelName,
                    startTime: startTime,
                    endTime: endTime,
                });
            }
        }
    };

    /** Remember the order of the requests. Two requests for the same time get the same replies, so that they count as one. */
    private addArchiveRequest = (yAxis: type_DataViewer_yAxis, startTime: number, endTime: number) => {
        const requests = this._archiveRequests.get(yAxis) ?? [];
        const newest = requests[requests.length - 1];
        if (newest === undefined || !isSameTime(newest, startTime, endTime)) {
            const others = requests.filter(request => !isSameTime(request, startTime, endTime));
            this._archiveRequests.set(yAxis, [...others.slice(-9), { startTime, endTime, answered: [] }]);
        }
    };

    /** Time of the oldest live sample of a trace, or Infinity. It is not xData[0], which may be an archived sample. */
    private findFirstLiveTime = (yAxis: type_DataViewer_yAxis): number => {
        const liveBegin = this._liveBegins.get(yAxis);
        return liveBegin === undefined ? Infinity : yAxis["xData"][liveBegin] ?? Infinity;
    };

    mapDbrDataWitNewArchiveData = (data: {
        displayWindowId: string;
        widgetKey: string;
        channelName: string;
        startTime: number; // ms since epoch
        endTime: number;
        archiveData: [number[], number[]];
    }) => {
        if (g_widgets1.isEditing()) {
            return;
        }
        const plot = this.getPlot();
        const channelNames = plot.getChannelNames();
        plot.yAxes.forEach((yAxis, index) => {
            if (channelNames[index] === data["channelName"]) {
                this.addArchivedSamples(yAxis, data["startTime"], data["endTime"], data["archiveData"]);
            }
        });
        this.beginGaps();
    };

    private addArchivedSamples = (yAxis: type_DataViewer_yAxis, startTime: number, endTime: number, [times, values]: [number[], number[]]) => {
        // live samples are exact, archived ones may be averages, so they never replace live samples
        const firstLiveTime = this.findFirstLiveTime(yAxis);
        const begin = this._liveBegins.get(yAxis);
        const firstValue = begin === undefined ? undefined : this._exactValues.get(yAxis)?.[0] ?? yAxis.yData[begin === 0 ? 0 : begin + 1];
        const size = archiveLimit(times, values, firstLiveTime, firstValue, { endTime });
        const requests = this._archiveRequests.get(yAxis) ?? [];
        const requestIndex = requests.findIndex(request => isSameTime(request, startTime, endTime));
        const newerRequests = requests.slice(requestIndex + 1).filter(({ answered }) => answered.length > 0);
        const request = requests[requestIndex];
        if (size === 0 || !this.makeRoomForArchivedSamples(yAxis, size, !request?.answered.length, newerRequests.length > 0)) {
            return;
        }
        if (request !== undefined) {
            const first = times[0], last = times[size - 1];
            // the same time can be asked for again and again
            request.answered = [...request.answered.filter(range => range[0] < first || range[1] > last), [first, last]];
        }

        // the reply is late: the samples of the newer requests, which can have more detail, are put over it again
        const newerSamples = newerRequests.flatMap(newer => newer.answered.map(range =>
            [...findArchivedSamples(yAxis["xData"], yAxis["yData"], ...range, this._liveBegins.get(yAxis)), newer.endTime] as const));
        this.mergeSamples(yAxis, times.slice(0, size), values.slice(0, size), endTime);
        newerSamples.forEach(samples => this.mergeSamples(yAxis, ...samples));

        const { xData, yData } = yAxis;
        if (firstLiveTime === Infinity) {
            // the last archived value was there until the end of the requested time
            xData[xData.length - 1] = Math.max(xData[xData.length - 1], Math.min(endTime, Date.now()));
        }
        if (this._gaps.has(yAxis) && !Number.isNaN(yData[yData.length - 1])) {
            // the archived samples reach over the gap, it begins after them and lasts until the next live sample
            this._gaps.delete(yAxis);
            this.beginGap(yAxis);
        }
    };

    private mergeSamples = (yAxis: type_DataViewer_yAxis, times: number[], values: number[], endTime: number) => {
        const oldSize = yAxis["xData"].length;
        // between the first and the last sample of a reply a gap can only come from the archive
        const isReportedGap = (time: number) => (this._archiveRequests.get(yAxis) ?? [])
            .some(({ answered }) => answered.some(([first, last]) => first <= time && time <= last));
        const [xData, yData] = mergeArchiveData(yAxis["xData"], yAxis["yData"], times, values, Math.min(endTime, this.findFirstLiveTime(yAxis)), isReportedGap);
        yAxis["xData"] = xData;
        yAxis["yData"] = yData;
        const liveBegin = this._liveBegins.get(yAxis);
        if (liveBegin === undefined && xData[xData.length - 2] === times[times.length - 1] && Number.isNaN(values[values.length - 1])) {
            // A real NaN has replaced the trailing synthetic gap. The legend must show this sample.
            this._gaps.delete(yAxis);
        }
        if (liveBegin !== undefined && xData.length !== oldSize) {
            // the live points are still the last ones, and the end of the archived line comes before the first one
            this._liveBegins.set(yAxis, xData.length - oldSize + liveBegin - (liveBegin === 0 ? 1 : 0));
        }
    };

    /**
     * The archived samples have as much room as the live ones. When there are more, only those of the newest request stay,
     * which are the ones that the user looks at. Each archive sends its own reply to a request.
     *
     * @returns whether the trace can take the new samples
     */
    private makeRoomForArchivedSamples = (yAxis: type_DataViewer_yAxis, newSize: number, isFirstReply: boolean, isLate: boolean): boolean => {
        const liveBegin = this._liveBegins.get(yAxis) ?? yAxis["xData"].length;
        if (liveBegin === 0 || liveBegin / 2 + newSize <= this.calcBufferSize(yAxis)) {
            return true;
        }
        if (isLate) {
            return false;
        }
        if (isFirstReply) {
            this._archiveRequests.get(yAxis)?.forEach(request => request.answered = []);
            // also the first live point, it is the end of the archived line
            yAxis["xData"].splice(0, liveBegin + 1);
            yAxis["yData"].splice(0, liveBegin + 1);
            if (this._liveBegins.has(yAxis)) {
                this._liveBegins.set(yAxis, 0);
            }
        }
        return true;
    };

    /** How many samples a trace keeps. An unusable number counts as the default. */
    private calcBufferSize = ({ bufferSize }: type_DataViewer_yAxis): number => {
        return bufferSize >= 1 ? bufferSize : defaultDataViewerYAxis.bufferSize;
    };

    /**
     * Live samples are exact, archived ones may be averages, so those from this time on give way to the first live sample.
     * addArchivedSamples() does the same when the live sample arrives first.
     */
    private removeArchivedSamplesFrom = (yAxis: type_DataViewer_yAxis, firstLiveTime: number, firstValue: number | string) => {
        const { xData, yData } = yAxis;
        const endPoint = xData.length - (this._gaps.has(yAxis) ? 3 : 1);
        const index = archiveLimit(xData, yData, firstLiveTime, firstValue, { endPoint });
        if (index === xData.length) {
            return;
        }
        // the first of these points is the end of the line before them, but the very first point of the trace is a sample
        const size = index === 0 ? 0 : index + 1;
        xData.splice(size);
        yData.splice(size);
        if (size > 0) {
            // The last point is the end of the previous value, including when the archive rounded the time.
            xData[size - 1] = firstLiveTime;
        }
    };

    // ---------------------- live data -------------------------------

    /**
     * Invoked whenever there are new data received by the display window client. Usually comes every 0.1 second, or
     * whenever the GET result arrives.
     *
     * This function does not update plot. The plot is updated periodically or in mouse/keyboard actions
     *
     * @param incomplete for the channels with missing samples: some are missing right before the samples with these indices
     */
    mapDbrDataWitNewData = (dbrDataList: ChannelBatch, incomplete: Record<string, number[]> = {}) => {
        const plot = this.getPlot();
        if (g_widgets1.isEditing()) {
            return;
        }

        const channelsManager = g_widgets1.getChannelsManager();
        const channelNames = plot.getChannelNames();

        plot.yAxes.forEach((yAxis, index) => {
            const channelName = channelNames[index];
            const key = channelName ? channelsManager.keyFor(channelName) : undefined;
            const samples = key ? dbrDataList[key] : undefined;
            const channel = key ? channelsManager.getChannel(key) : undefined;
            if (key === undefined || samples === undefined || channel === undefined) {
                return;
            }

            let start = 0;
            for (const index of incomplete[key] ?? []) {
                this.addSamples(yAxis, channelName, channel, samples.slice(start, index));
                this.beginGapAfterLastSample(yAxis);
                start = index;
            }
            this.addSamples(yAxis, channelName, channel, samples.slice(start));
        });
    };

    /**
     * Start the live line of a trace that has none, or that ends with a gap, with the present value of its PV. A PV that
     * the window already monitors, for example for another widget, sends no sample to a new trace until it changes. A PV
     * that is not connected yet is left alone, its first sample comes by itself.
     */
    addPresentSample = async (yAxis: type_DataViewer_yAxis) => {
        const plot = this.getPlot();
        const hasNoValue = () => !this._liveBegins.has(yAxis) || this._gaps.has(yAxis);
        const findChannelName = () => plot.getChannelNames()[plot.yAxes.indexOf(yAxis)];
        const channelName = findChannelName();
        const channel = channelName ? g_widgets1.getChannelsManager().findChannel(channelName) : undefined;
        if (!channel?.isConnected() || !hasNoValue()) {
            return;
        }
        // the network can be slow when the computer has just woken up
        const sample = await channel.get(30);
        // meanwhile the trace can have a live sample, or another PV
        if (sample !== undefined && channel.isConnected() && hasNoValue() && findChannelName() === channelName) {
            const first = !this._liveBegins.has(yAxis);
            this.addSamples(yAxis, channelName, channel, [sample]);
            if (first && this._liveBegins.has(yAxis)) {
                this._initialReads.set(yAxis, sample);
            }
        }
    };

    private addSamples = (yAxis: type_DataViewer_yAxis, channelName: string, channel: RendererChannel, samples: ChannelSample[]) => {
        if (!this.checkPause()) {
            return;
        }
        for (const sample of samples) {
            const value = this.calcPlotValue(sample, channelName, channel);
            const timeStamp = channel instanceof PvaChannel
                ? this.calcPvaTimeStamp(yAxis, channel, sample)
                : value === undefined ? undefined : this.calcTimeStamp(sample);
            if (value !== undefined && timeStamp !== undefined) {
                const read = this._initialReads.get(yAxis);
                if (read !== undefined) {
                    // Only this first event can be the copy of the GET. Keep every subsequent event,
                    // even when the PV reports the very same value and timestamp again.
                    this._initialReads.delete(yAxis);
                    if (Object.is(value, this._lastSamples.get(yAxis)?.[1]) && sameAcquisition(channel, read, sample)) {
                        continue;
                    }
                }
                // The PV can have got this value before it was disconnected. The new line still starts after the gap. When
                // the clock of the server is behind, the next samples are older than that, too: they count from their
                // arrival until the time stamps have passed the line, which must not go back over the gap.
                // When the clock is ahead, the sample from before the gap, which is sent again, can be newer than the line.
                const { xData } = yAxis;
                const [lastTimeStamp] = this._lastSamples.get(yAxis) ?? [-Infinity];
                const isSentAgain = !this._missingSamples.delete(yAxis) && timeStamp <= lastTimeStamp;
                const isLate = (this._gaps.has(yAxis) || this._lateClocks.has(yAxis))
                    && (timeStamp < xData[xData.length - 2] || isSentAgain);
                if (isLate) {
                    this._lateClocks.add(yAxis);
                } else {
                    this._lateClocks.delete(yAxis);
                }
                this.addSample(yAxis, isLate ? Date.now() : timeStamp, value);
                this._gaps.delete(yAxis);
                this._lastSamples.set(yAxis, [timeStamp, value]);
            }
        }

        this.removeOldSamples(yAxis);
    };

    /**
     * Keep only as many live samples as the buffer has room for. The archived ones before them stay. The time between is a
     * gap, which grows with each sample that is removed. The archive can fill it.
     */
    private removeOldSamples = (yAxis: type_DataViewer_yAxis) => {
        const { xData, yData } = yAxis;
        const begin = this._liveBegins.get(yAxis) ?? 0;
        // two points for each sample, see traceData.ts
        const overSize = 2 * Math.floor((xData.length - begin) / 2 - this.calcBufferSize(yAxis));
        if (!(overSize > 0)) {
            return;
        }
        this._exactValues.get(yAxis)?.splice(0, overSize / 2);
        if (begin === 0) {
            xData.splice(0, overSize);
            yData.splice(0, overSize);
            return;
        }
        // The live part begins with a pair: the value before, which is NaN if there is a gap already, and the first live
        // sample. The pair of the first sample that is kept is now the end of the gap. The newest sample always stays.
        const end = Math.min(begin + overSize, xData.length - 3);
        yData[end] = NaN;
        if (Number.isNaN(yData[begin])) {
            xData.splice(begin, end - begin);
            yData.splice(begin, end - begin);
        } else {
            // the archived line ends at the first live sample
            xData.splice(begin + 1, end - begin - 1, xData[begin]);
            yData.splice(begin + 1, end - begin - 1, NaN);
            this._liveBegins.set(yAxis, begin + 2);
        }
    };

    /**
     * The number that a sample has on the plot, or undefined if it cannot be plotted. A 64-bit integer that does not fit
     * into a number is a text.
     */
    private calcPlotValue = (sample: ChannelSample, channelName: string, channel: RendererChannel): number | string | undefined => {
        if (typeof sample !== "object" || sample === null) {
            Log.debug("data is not valid", sample);
            return undefined;
        }
        // "X.SEVR" has no monitor of its own, the severity comes with the samples of "X"
        if (g_widgets1.getChannelsManager().isSeverityView(channelName, channel)) {
            return "severity" in sample && typeof sample.severity === "number" ? sample.severity : undefined;
        }
        // A PVA sample starts at the PV, also if the channel is one field of it. Only an enum has its number in the field
        // "index": that of a union tells which member is selected, and in any other structure it can be anything.
        const value = channel instanceof PvaChannel && (channel.getPvRequest() !== "" || channel.isEnum())
            ? channel.getPvaFieldData(channel.getValuePvRequest(), sample)
            : "value" in sample ? sample.value : undefined;
        if (typeof value === "boolean") {
            return Number(value);
        }
        if (typeof value === "string" && channel instanceof PvaChannel) {
            // a 64-bit integer that does not fit into a number comes as text
            const typeIndex = channel.getPvaFieldType(channel.getValuePvRequest())?.typeIndex;
            return typeIndex === "0x23" || typeIndex === "0x27" ? value : undefined;
        }
        return typeof value === "number" ? value : undefined;
    };

    /**
     * Time of a PVA sample in ms since the UNIX epoch. It is called for each sample in their order: after the first
     * update a server sends only the fields that it has set, so a part of the time stamp can be missing. If all of it is
     * missing, the server does not tell the time, and the sample counts as new.
     */
    private calcPvaTimeStamp = (yAxis: type_DataViewer_yAxis, channel: PvaChannel, sample: ChannelSample): number => {
        const update = channel.getPvaFieldData("timeStamp", sample);
        if (typeof update !== "object" || update === null) {
            return Date.now();
        }
        const stamp = { ...(this._pvaTimeStamps.get(yAxis) ?? channel.getPvaFieldData("timeStamp")), ...update };
        this._pvaTimeStamps.set(yAxis, stamp);
        const { secondsPastEpoch, nanoseconds } = stamp;
        // sometimes the channel was never processed
        return typeof secondsPastEpoch === "number" && secondsPastEpoch !== 0 && typeof nanoseconds === "number"
            ? calcTimeMs(secondsPastEpoch, nanoseconds) : Date.now();
    };

    /**
     * Time of a sample in ms since the UNIX epoch, or undefined if it has no time stamp. For all protocols but PVA.
     */
    private calcTimeStamp = (sample: ChannelSample): number | undefined => {
        if (typeof sample !== "object" || sample === null) {
            return undefined;
        }
        const secondsSinceEpoch = "secondsSinceEpoch" in sample ? sample.secondsSinceEpoch : undefined;
        const nanoSeconds = "nanoSeconds" in sample ? sample.nanoSeconds : undefined;
        if (typeof secondsSinceEpoch !== "number" || typeof nanoSeconds !== "number") {
            Log.info("new data does not have time stamp");
            return undefined;
        }

        // sometimes the channel was never processed
        if (secondsSinceEpoch === 0) {
            Log.info("new data has 0 value time stamp", sample);
            return Date.now();
        }

        // convert EPICS timestamp to UNIX timestamp, an EpicsDate has only whole milliseconds
        return epicsUnixDt + calcTimeMs(secondsSinceEpoch, nanoSeconds);
    };

    /**
     * Add one live sample to the x and y data.
     *
     * (1) remove patch point Z
     *
     * (2) add point A, this point as new time stamp, but with old value
     *
     * (3) add point B, this point has new time stamp, and new value
     *
     * (4) add new patch point Z', this point has current time stamp, and new value
     */
    private addSample = (yAxis: type_DataViewer_yAxis, timeStamp: number, value: number | string) => {
        const xData = yAxis["xData"];
        const yData = yAxis["yData"];
        if (!this._liveBegins.has(yAxis)) {
            this.removeArchivedSamplesFrom(yAxis, timeStamp, value);
            if (timeStamp > xData[xData.length - 1] && !Number.isNaN(yData[yData.length - 1])) {
                // Nobody knows the value from the end of the archived line until now.
                this.beginGap(yAxis);
            }
            // instead of the last point, which only extends the line
            this._liveBegins.set(yAxis, Math.max(xData.length - 1, 0));
        }

        // (1)
        xData.pop();
        const oldValue = yData.pop();

        // (2)
        if (oldValue !== undefined) {
            xData.push(timeStamp);
            yData.push(oldValue);
        }

        // (3)
        if (typeof value === "string") {
            const exact = this._exactValues.get(yAxis) ?? [];
            exact[Math.floor((xData.length - (this._liveBegins.get(yAxis) ?? 0)) / 2)] = value;
            this._exactValues.set(yAxis, exact);
        }
        const plotted = Number(value);
        xData.push(timeStamp);
        yData.push(plotted);

        // (4)
        xData.push(Date.now());
        yData.push(plotted);
    };

    // ---------------------- export -------------------------------

    exportData = () => {
        const result = this.prepareExportData();

        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const mainProcessMode = displayWindowClient.getMainProcessMode();
        if (mainProcessMode === "web") {
            const blob = new Blob([JSON.stringify(result, null, 4)], { type: "text/json" });
            const dateNowStr = EpicsDate.fromNow().toString();
            const suggestedName = `DataViewer-data-${dateNowStr}.json`;
            const description = "Data Viewer data";
            const applicationKey = "application/json";
            const applicationValue = [".json"];
            displayWindowClient.getDisplayWindowFile().downloadData(blob, suggestedName, description, applicationKey, applicationValue);
        } else {
            displayWindowClient.getIpcManager().sendFromRendererProcess("save-data-to-file", {
                displayWindowId: displayWindowClient.getWindowId(),
                data: result,
                fileName: "",
                preferredFileTypes: ["json"],
            });
        }
    };

    prepareExportData = () => {
        const plot = this.getPlot();
        const result: Record<string, { Time: string[], Data: (number | string | null)[] }> = {};
        const channelNames = plot.getChannelNames();
        plot.yAxes.forEach((yAxis, index) => {
            const x = yAxis["xData"];
            const y = yAxis["yData"];
            const processedX: string[] = [];
            const processedY: (number | string | null)[] = [];
            const liveBegin = this._liveBegins.get(yAxis) ?? x.length;
            const exact = this._exactValues.get(yAxis);
            // Every second point extends the previous value. An archive bin ends with its average.
            // A gap at that same time is separate, as are all live samples with equal times.
            for (let jj = 0; jj < x.length - 1; jj += 2) {
                if (jj + 2 < liveBegin && x[jj] === x[jj + 2] && !Number.isNaN(y[jj + 2])) {
                    continue;
                }
                processedX.push(EpicsDate.fromUnixTimeMs(x[jj]).toString());
                const original = jj < liveBegin ? undefined : exact?.[Math.floor((jj - liveBegin) / 2)];
                processedY.push(original ?? (Number.isNaN(y[jj]) ? null : y[jj]));
            }
            // a PV can be plotted more than once, its traces need not have the same samples
            let name = channelNames[index];
            for (let number = 2; Object.hasOwn(result, name); number++) {
                name = `${channelNames[index]} (${number})`;
            }
            result[name] = {
                Time: processedX,
                Data: processedY,
            };
        });
        return result;
    };
}
