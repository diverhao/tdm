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
        received[index] = await request;
        if (received[index] === undefined) {
            return;
        }
        // Where two archives have data for the same time, the plot shows the data that comes last. This must
        // not depend on their speed, so the archives further down in the list are sent again.
        for (const archiveData of received.slice(index)) {
            if (archiveData !== undefined) {
                send(archiveData);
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
