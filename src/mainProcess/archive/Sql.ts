import type oracledb from "oracledb";
import { Log } from "../../common/Log";
import { withTimeLimit } from "../global/withTimeLimit";
import { arrangeSamples, type type_archivedSample } from "./arrangeSamples";

// The database refused the login. Trying again with the same password can lock the account.
const LOGIN_REFUSED_CODES = ["ORA-01017", "ORA-28000", "ORA-28001"];

/**
 * Reads archived samples from an Oracle database.
 *
 * The connection is opened when the object is created. After the connection was lost, or
 * could not be opened, the next request for data opens a new one.
 */
export class Sql {
    private _connection: oracledb.Connection | undefined = undefined;
    // the attempt to connect that is in progress
    private _connecting: Promise<void> | undefined = undefined;
    // no new attempt to connect before this time, on the clock of performance.now()
    private _nextConnectTime: number = 0;
    // quit() was called, or the database refused the login
    private _closed: boolean = false;
    // the end of the last request in the queue, it never rejects and does not hold the data
    private _lastRequest: Promise<void> = Promise.resolve();
    private readonly _userName: string;
    private readonly _password: string;
    private readonly _connectionString: string;

    // how long to wait after a failed attempt to connect
    readonly reconnectDelayMs = 10000;
    // An attempt to connect is given up after this time. The driver has a time limit for each address in the connection
    // string, and none for the login, which a database that hangs does not answer.
    readonly connectTimeLimitMs = 120000;
    // the server stops a call that takes longer than this
    readonly callTimeoutMs = 30000;
    // a server that is gone does not stop a call, then the connection is given up after this time
    readonly noAnswerTimeoutMs = 35000;

    constructor(input: {
        userName: string,
        password: string,
        connectionString: string,
    }) {
        this._userName = input["userName"];
        this._password = input["password"];
        this._connectionString = input["connectionString"].replaceAll("\\n", "\n");
        this.connectDb();
    }

    // --------------------------- connection ---------------------------

    /**
     * Open the connection. It never rejects. Callers that come while an attempt is in progress share it.
     */
    connectDb = (): Promise<void> => {
        if (this._connecting === undefined) {
            this._connecting = this.openConnection().finally(() => {
                this._connecting = undefined;
            });
        }
        return this._connecting;
    }

    private openConnection = async (): Promise<void> => {
        if (this._closed || this._connection !== undefined || performance.now() < this._nextConnectTime) {
            return;
        }
        const attempt = this.requestConnection();
        try {
            const connection = await withTimeLimit(attempt, this.connectTimeLimitMs, "The connection to Oracle Database");
            if (this._closed) {
                // quit() was called in the meantime
                this.closeConnection(connection);
                return;
            }
            connection.callTimeout = this.callTimeoutMs;
            this._connection = connection;
            Log.info("Successfully connected to Oracle Database");
        } catch (e) {
            this._nextConnectTime = performance.now() + this.reconnectDelayMs;
            this.stopIfLoginRefused(e);
            // the database may still answer after the time limit
            attempt.then(this.closeConnection, this.stopIfLoginRefused);
            Log.error("Cannot connect to Oracle Database", e);
        }
    }

    private requestConnection = async (): Promise<oracledb.Connection> => {
        const driver = await this.loadDriver();
        return driver.getConnection({
            user: this._userName,
            password: this._password,
            connectionString: this._connectionString,
            // [s] for each address in the connection string: until the computer answers, and until the database does
            transportConnectTimeout: 20,
            connectTimeout: 30,
        });
    }

    private stopIfLoginRefused = (e: unknown) => {
        if (LOGIN_REFUSED_CODES.includes((e as { code?: string }).code ?? "")) {
            this._closed = true;
        }
    }

    quit = () => {
        this._closed = true;
        if (this._connection !== undefined) {
            this.dropConnection(this._connection);
        }
    }

    // most profiles have no Oracle archive, so the driver is not loaded at start
    private loadDriver = async () => {
        return (await import("oracledb")).default;
    }

    /**
     * Get the connection, open one if necessary.
     */
    private obtainConnection = async (): Promise<oracledb.Connection | undefined> => {
        if (this._connection === undefined) {
            await this.withTimeLimit(this.connectDb());
        }
        return this._connection;
    }

    private closeConnection = (connection: oracledb.Connection) => {
        connection.close().catch(e => Log.debug("Error closing the Oracle connection", e));
    }

    private dropConnection = (connection: oracledb.Connection) => {
        if (this._connection === connection) {
            this._connection = undefined;
            this.closeConnection(connection);
        }
    }

    /**
     * Find out after a failed query if the connection still works. If not, it is dropped.
     */
    private checkConnection = async (connection: oracledb.Connection): Promise<boolean> => {
        if (this._connection !== connection) {
            return false;
        }
        try {
            if (connection.isHealthy()) {
                await this.withTimeLimit(connection.ping(), connection);
                return true;
            }
        } catch (e) {
            Log.debug("Oracle connection does not answer", e);
        }
        this.dropConnection(connection);
        return false;
    }

    /**
     * Wait for the database, but not for ever. A connection that does not answer in time is dropped.
     */
    private withTimeLimit = async <T>(call: Promise<T>, connection?: oracledb.Connection): Promise<T> => {
        let timer: NodeJS.Timeout | undefined = undefined;
        const timeLimit = new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
                if (connection !== undefined) {
                    this.dropConnection(connection);
                }
                reject(new Error(`No answer from Oracle Database within ${this.noAnswerTimeoutMs / 1000} s`));
            }, this.noAnswerTimeoutMs);
        });
        try {
            return await Promise.race([call, timeLimit]);
        } finally {
            clearTimeout(timer);
        }
    }

    // ------------------------------ data ------------------------------

    /**
     * Read the samples of one channel as [times, values]. It returns `undefined` upon any failure.
     */
    requestArchiveData = (channelName: string, startTime: number, endTime: number): Promise<[number[], number[]] | undefined> => {
        // The connection handles one call after the other. The requests wait here instead of
        // in the driver, so that the waiting does not count for the time limit of a call.
        const request = this._lastRequest.then(async () => {
            try {
                const archiveData = await this.getChannelDataForDataViewer(channelName, startTime, endTime);
                if (archiveData === undefined) {
                    Log.error("Cannot obtain archive data for", channelName, "from", startTime, "to", endTime);
                }
                return archiveData;
            } catch (e) {
                Log.error("Failed to request archive data for", channelName, e);
                return undefined;
            }
        });
        this._lastRequest = request.then(() => { });
        return request;
    }

    private getChannelDataForDataViewer = async (channelName: string, startTime: number, endTime: number): Promise<[number[], number[]] | undefined> => {
        const connection = await this.obtainConnection();
        if (connection === undefined) {
            return undefined;
        }
        try {
            return await this.readSamples(connection, channelName, startTime, endTime);
        } catch (e) {
            if (await this.checkConnection(connection)) {
                // the query is wrong, not the connection
                throw e;
            }
            Log.error("Lost the connection to Oracle Database, connect again", e);
        }
        const newConnection = await this.obtainConnection();
        if (newConnection === undefined) {
            return undefined;
        }
        return this.readSamples(newConnection, channelName, startTime, endTime);
    }

    private getChannelId = async (connection: oracledb.Connection, channelName: string): Promise<number | undefined> => {
        const result = await this.withTimeLimit(
            connection.execute<unknown[]>("SELECT channel_id FROM chan_arch.channel WHERE NAME = :name", { name: channelName }),
            connection
        );
        const channelId = result.rows?.[0]?.[0];
        return typeof channelId === "number" ? channelId : undefined;
    }

    private readSamples = async (connection: oracledb.Connection, channelName: string, startTime: number, endTime: number): Promise<[number[], number[]] | undefined> => {
        const channelId = await this.getChannelId(connection, channelName);
        if (channelId === undefined) {
            // this channel is not archived
            return undefined;
        }

        // PL/SQL query
        const sql = `
        BEGIN
          :out_param := chan_arch.archive_reader_pkg.get_browser_data(:channel_id, :start_time, :end_time, :count);
        END;
      `;

        const driver = await this.loadDriver();
        const execResult = await this.withTimeLimit(
            connection.execute<{ out_param?: oracledb.ResultSet<unknown[]> }>(
                sql,
                {
                    out_param: { dir: driver.BIND_OUT, type: driver.CURSOR }, // OUT parameter for result set (cursor)
                    channel_id: channelId,
                    start_time: new Date(startTime),
                    end_time: new Date(endTime),
                    count: 6000, // total number of data we want to fetch
                },
                {
                    fetchArraySize: 1000,
                    resultSet: true,
                }
            ),
            connection
        );

        const cursor = execResult.outBinds?.out_param;
        if (!cursor) {
            return undefined;
        }

        try {
            return await this.readCursor(connection, cursor);
        } finally {
            // an open cursor counts against the limit of the database session
            cursor.close().catch(e => Log.debug("Error closing the Oracle cursor", e));
        }
    }

    /**
     * Read the rows as [times, values]. A row without a number, for example since the archiver was switched off or the PV was
     * disconnected, becomes NaN: the value is not known from then on, so that the trace has a gap until the next number.
     */
    private readCursor = async (connection: oracledb.Connection, cursor: oracledb.ResultSet<unknown[]>): Promise<[number[], number[]]> => {
        const numRows = 1000;
        const isDownSampled = cursor.metaData.length === 9;
        const samples: type_archivedSample[] = [];

        // each transmission sends 1000 rows of data
        let rows = await this.withTimeLimit(cursor.getRows(numRows), connection);
        while (rows.length > 0) {
            for (const row of rows) {
                if (isDownSampled) {
                    // down sampled data
                    // [
                    //     2,                        // index, invalide data has index of -1
                    //     2025-03-01T09:00:04.937Z, // time stamp, Date
                    //     null,                     // severity
                    //     null,                     // alarm
                    //     1711419.2919311523,       // min value
                    //     1712502.6889038086,       // max value
                    //     1712129.4284871418,       // average value
                    //     null,                     //
                    //     3                         // # of data in this time span
                    // ]
                    const [, timeStamp, , , valMin, valMax, valAvg] = row;
                    if (timeStamp instanceof Date) {
                        const time = timeStamp.getTime();
                        if (this.isSample(valMin) && this.isSample(valMax) && this.isSample(valAvg)) {
                            samples.push([time, valMin, valMax, valAvg]);
                        } else {
                            samples.push([time, NaN]);
                        }
                    }
                } else {
                    // full data, each row corresponds to one data
                    // SMPL_TIME, SEVERITY_ID, STATUS_ID, NUM_VAL, FLOAT_VAL, STR_VAL
                    // [ 2025-03-01T08:59:59.937Z, 8, 35, null, 1709252.630493164, null ]
                    // integer and enum channels have NUM_VAL, and FLOAT_VAL is null
                    const [timeStamp, , , numVal, floatVal] = row;
                    const val = floatVal ?? numVal;
                    if (timeStamp instanceof Date) {
                        samples.push([timeStamp.getTime(), this.isSample(val) ? val : NaN]);
                    }
                }
            }
            rows = await this.withTimeLimit(cursor.getRows(numRows), connection);
        }
        if (samples.every(([, value]) => Number.isNaN(value))) {
            return [[], []];
        }
        // the rows without a value may stand apart from the others
        return arrangeSamples(samples);
    }

    // NaN and Infinity cannot be plotted
    private isSample = (value: unknown): value is number => {
        return Number.isFinite(value);
    }
}
