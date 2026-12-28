import type { IpcDispWinToMainProc } from "../../common/types/IpcEventArgType";
import { Log } from "../../common/Log";
import type { MainProcess } from "../mainProcess/MainProcess";

/**
 * [times, values]
 */
type type_archiveData = [number[], number[]];

/**
 * The archives store the PV name without protocol. A PVA field path is not part of the PV name.
 *
 * @returns undefined for a local or global channel, an invalid name, or a PVA field that is not archived
 */
const getArchiveName = (mainProcess: MainProcess, channelName: string): string | undefined => {
    const [protocol, name] = mainProcess.getChannelAgentsManager().normalizeName(channelName)?.split("://") ?? [];
    switch (protocol) {
        case "ca": return name;
        case "pva": {
            const [pvName, ...fields] = name.split("/");
            // the archives have the value of a PV, but for example not its limits or its severity
            return ["", "value", "value.index"].includes(fields.join(".")) ? pvName : undefined;
        }
        default: return undefined;
    }
}

/** Whether the times from the first to the last sample overlap. An archive can be the continuation of another one. */
const haveSameTimes = ([times1]: type_archiveData, [times2]: type_archiveData): boolean => {
    return times1[0] <= times2[times2.length - 1] && times2[0] <= times1[times1.length - 1];
}

/**
 * Read the data of a channel from all archives in the profile.
 *
 * @param send called for the data of each archive as soon as it arrives. The data is not processed here, the main
 *             process has less time than the window.
 */
export const requestArchiveData = async (
    mainProcess: MainProcess,
    { channelName, startTime, endTime }: IpcDispWinToMainProc["request-archive-data"],
    send: (archiveData: type_archiveData) => void,
): Promise<void> => {
    const archiveName = getArchiveName(mainProcess, channelName);
    if (archiveName === undefined) {
        Log.info("There is no archive data for", channelName);
        return;
    }

    const sql = mainProcess.getSql();
    const appliances = mainProcess.getArchiverAppliances().getAppliances();
    if (sql === undefined && appliances.length === 0) {
        Log.error("Cannot obtain archive data for", channelName, "because no archive is configured in the profile");
        return;
    }

    // a slow archive must not delay the others, so each result is sent when it arrives
    const received: (type_archiveData | undefined)[] = [];
    const sendResult = async (request: Promise<type_archiveData | undefined>, index: number) => {
        const archiveData = await request;
        if (archiveData === undefined || archiveData[0].length === 0) {
            return;
        }
        received[index] = archiveData;
        send(archiveData);
        // Where two archives have data for the same time, the plot shows the data that comes last. This must
        // not depend on their speed, so the archives further down in the list are sent again. Each of them can replace data
        // of the next ones, too.
        const sent = [archiveData];
        for (const later of received.slice(index + 1)) {
            if (later !== undefined && sent.some(data => haveSameTimes(data, later))) {
                sent.push(later);
                send(later);
            }
        }
    };
    const requests = appliances.map((appliance) => appliance.requestArchiveData(archiveName, startTime, endTime, true));
    if (sql !== undefined) {
        requests.unshift(sql.requestArchiveData(archiveName, startTime, endTime));
    }
    const results = await Promise.allSettled(requests.map(sendResult));
    for (const result of results) {
        if (result.status === "rejected") {
            Log.error("Failed to obtain archive data for", channelName, result.reason);
        }
    }
}
