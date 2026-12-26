import pidusage from "pidusage";

export type type_processUsage = {
    "CPU usage [%]": number,
    "Memory usage [MB]": number,
    "Uptime [s]": number,
};

/** Shown for a process that does not exist, or that cannot be measured. */
export const unknownProcessUsage: type_processUsage = {
    "CPU usage [%]": -1,
    "Memory usage [MB]": -1,
    "Uptime [s]": -1,
};

/**
 * Measure several processes at once. On macOS each measurement starts one "ps" program, no matter how
 * many processes it is for.
 *
 * pidusage is used for the main and the renderer processes instead of the process API of Electron, because the CPU
 * usage from Electron is not correct, and its memory usage is that of the compressed memory. At least on macOS the
 * uncompressed memory is more than twice as large. The memory usage from pidusage is consistent with ps and htop.
 *
 * @returns the usage of each process that could be measured, by its process ID
 */
export const readProcessUsages = async (pids: number[]): Promise<Map<number, type_processUsage>> => {
    const usages = new Map<number, type_processUsage>();
    // one invalid process ID would spoil the whole measurement
    const validPids = [...new Set(pids)].filter((pid) => Number.isInteger(pid) && pid > 0);
    if (validPids.length === 0) {
        return usages;
    }
    try {
        const stats = await pidusage(validPids);
        for (const pid of validPids) {
            const stat = stats[pid];
            // a process may have ended in the meantime
            if (stat) {
                usages.set(pid, {
                    "CPU usage [%]": stat["cpu"],
                    "Memory usage [MB]": Math.round(stat["memory"] / 1024 / 1024),
                    "Uptime [s]": Math.round(stat["elapsed"] / 1000),
                });
            }
        }
    } catch (e) {
        // the table shows unknown values
    }
    return usages;
};
