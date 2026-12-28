/**
 * Milliseconds from the Unix epoch (1970-01-01 00:00:00 UTC) to the EPICS epoch
 * (1990-01-01 00:00:00 UTC), i.e. 631152000000 ms.
 *
 * `unixTimeMs = epicsTimeMs + epicsUnixDt`
 */
export const epicsUnixDt: number = (Date.UTC(90, 0, 1, 0, 0, 0, 0) - Date.UTC(70, 0, 1, 0, 0, 0, 0));

/**
 * The time in ms of a time stamp with seconds and nanoseconds. Only whole microseconds are used: a number cannot hold the
 * nanoseconds since 1970, and the last ones of a day would become the next day.
 */
export const calcTimeMs = (seconds: number, nanoseconds: number): number => seconds * 1000 + Math.floor(nanoseconds / 1000) / 1000;

/**
 * A point in time that can be created from, and read back in, either of the two epochs used in TDM:
 *
 * - **EPICS epoch**: 1990-01-01 00:00:00 UTC, used by Channel Access timestamps, loc:// and glb://.
 * - **Unix epoch**: 1970-01-01 00:00:00 UTC, used by PV Access timestamps, JavaScript `Date`, file times, logs, etc.
 *
 * The two differ by {@link epicsUnixDt} milliseconds. The time is stored internally as a
 * JavaScript `Date` in {@link EpicsDate.date}.
 *
 * The constructor is private. Create instances with the static factories:
 * {@link EpicsDate.fromEpicsTimeMs}, {@link EpicsDate.fromUnixTimeMs} or {@link EpicsDate.fromNow}.
 *
 * @example
 * // from a CA timestamp (seconds + nanoseconds past the EPICS epoch)
 * const t = EpicsDate.fromEpicsTimeMs(calcTimeMs(secondsPastEpoch, nanoSeconds));
 * t.toString();           // "2025-04-03 00:44:53.704" (local time)
 * t.toStringAsFileName(); // "2025-04-03_00-44-53_704"
 * t.getUnixTimeMs();      // ms since 1970-01-01 UTC
 * t.getEpicsTimeMs();     // ms since 1990-01-01 UTC
 */
export class EpicsDate {
    /** The underlying JavaScript `Date`. */
    readonly date: Date;

    /**
     * @param epicsTimeMs milliseconds since the EPICS epoch (1990-01-01 00:00:00 UTC)
     */
    private constructor(epicsTimeMs: number) {
        const unixTimeMs = epicsTimeMs + epicsUnixDt;
        this.date = new Date(unixTimeMs);
    }

    /**
     * Create an `EpicsDate` from milliseconds since the Unix epoch (1970-01-01 00:00:00 UTC),
     * e.g. the value of `Date.getTime()`.
     */
    static fromUnixTimeMs = (unixTimeMs: number): EpicsDate => {
        const epicsTimeMs = unixTimeMs - epicsUnixDt;
        return new EpicsDate(epicsTimeMs);
    }

    /**
     * Create an `EpicsDate` from milliseconds since the EPICS epoch (1990-01-01 00:00:00 UTC),
     * e.g. a CA timestamp converted to ms.
     */
    static fromEpicsTimeMs = (epicsTimeMs: number): EpicsDate => {
        return new EpicsDate(epicsTimeMs);
    }

    /**
     * Create an `EpicsDate` for the current time.
     */
    static fromNow = () => {
        return EpicsDate.fromUnixTimeMs(Date.now());
    }

    /**
     * Format as `YYYY-MM-DD HH:mm:ss.SSS` in the **local** time zone.
     */
    toString = () => {
        let date = this.date;
        // the Date.getXxx() gives the local time, not the UTC time
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const seconds = String(date.getSeconds()).padStart(2, '0');
        const milliseconds = String(date.getMilliseconds()).padStart(3, '0');
        // Construct the formatted date string
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}.${milliseconds}`;
    }

    /**
     * Same as {@link EpicsDate.toString}, but safe to use in a file name:
     * `YYYY-MM-DD_HH-mm-ss_SSS` in the local time zone.
     */
    toStringAsFileName = () => {
        return this.toString().replaceAll(" ", "_").replaceAll(":", "-").replaceAll(".", "_");
    }

    /**
     * Get milliseconds since the Unix epoch (1970-01-01 00:00:00 UTC).
     */
    getUnixTimeMs = () => {
        return this.date.getTime();
    }

    /**
     * Get milliseconds since the EPICS epoch (1990-01-01 00:00:00 UTC).
     */
    getEpicsTimeMs = () => {
        return this.date.getTime() - epicsUnixDt;
    }
}
