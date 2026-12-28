const { test } = require("node:test");
const assert = require("node:assert/strict");
const { serve } = require("./support/http.cjs");
const { built } = require("./support/main.cjs");
const { ArchiverAppliance } = built("mainProcess/archive/ArchiverAppliance");
const { ArchiverAppliances } = built("mainProcess/archive/ArchiverAppliances");
const { Sql } = built("mainProcess/archive/Sql");

const sample = (secs, val) => ({ secs, nanos: 500000000, val, severity: 0, status: 0 });
const reply = data => JSON.stringify([{ meta: { name: "PV" }, data }]);

test("archiver addresses keep their scheme, blank and repeated ones are left out", () => {
    const urls = new ArchiverAppliances([" a:17668/retrieval/ ", "http://a:17668/retrieval", "HTTPS://b/retrieval", "", " ", "https://c"])
        .getAppliances().map(appliance => appliance.getRetrievalUrl());
    assert.deepEqual(urls, ["http://a:17668/retrieval", "HTTPS://b/retrieval", "https://c"]);
});

test("a gap begins at an archiver sample that is not a number, single and binned samples are kept", () => {
    const { convertArchiveData } = new ArchiverAppliance("a");
    assert.deepEqual(
        convertArchiveData({ data: [sample(1, 5), sample(2, "NaN"), sample(3, null), sample(4, [3, 0.1, 2, 4, 10]), sample(5, [null, 0, 1, 2, 3])] }),
        [[1500, 2500, 3500, 4500, 4500, 4500, 5500], [5, NaN, NaN, 2, 4, 3, NaN]],
    );
    assert.deepEqual(convertArchiveData({ data: [] }), [[], []]);
    // a time stamp that is no time does not spoil the other samples
    const [good, ...bad] = [sample(1, 5), { ...sample(2, 6), nanos: undefined }, ...["x", null].map(secs => ({ ...sample(3, 7), secs }))];
    assert.deepEqual(convertArchiveData({ data: [...bad, good] }), [[1500], [5]]);
    // the last nanoseconds of a second belong to it
    assert.equal(Math.floor(convertArchiveData({ data: [{ ...sample(1735689599, 5), nanos: 999999999 }] })[0][0]), 1735689599999);
    // but 0 is a time
    assert.deepEqual(convertArchiveData({ data: [sample(0, 5)] }), [[500], [5]]);
    // the samples come in the order of their times
    assert.deepEqual(convertArchiveData({ data: [sample(1, 8), sample(3, 6), sample(2, [7, 1, 5, 9, 4])] }), [[1500, 2500, 2500, 2500, 3500], [8, 5, 9, 7, 6]]);
    assert.throws(() => convertArchiveData({ data: [sample(1, "text"), sample(2, "other")] }), /no sample is a number/);
});

test("the samples of an array PV with five elements are not taken for the statistics of time bins", () => {
    const { convertArchiveData } = new ArchiverAppliance("a");
    const convert = (...values) => convertArchiveData({ data: values.map((value, index) => sample(index, value)) });
    const arrays = {
        "the mean is outside": [101, 102, 103, 104, 105], "a negative deviation": [2, -1, 1, 3, 5], "a large deviation": [2, 9, 1, 3, 5],
        "a broken count": [2, 1, 1, 3, 1.5], "no samples": [0, 0, 0, 0, 0], "the limits are exchanged": [2, 0, 3, 1, 5],
    };
    for (const [name, array] of Object.entries(arrays)) {
        assert.throws(() => convert(array), /no sample is a number/, name);
        // one of them is enough to know what the others are
        assert.throws(() => convert([2, 0.5, 1, 3, 5], array), /no sample is a number/, name);
        assert.deepEqual(convert(7, array)[1], [7, NaN], name);
    }
    // the length of an array PV can change
    assert.throws(() => convert([2, 1, 1, 3, 5], [7, 4, 1, 3]), /no sample is a number/);
    // the mean is not exact, and one sample has no deviation
    const mean = 0.1 + 0.2;
    assert.deepEqual(convert([mean, 0, 0.3, 0.3, 9], [5, null, 5, 5, 1], [-2, 0.5, -3, -1, 4])[1], [0.3, 0.3, mean, 5, 5, 5, -3, -1, -2]);
});

test("an archiver request reads the reply and refuses what is not archive data", async t => {
    let body = "", status = 200, query;
    const url = await serve(t, (request, response) => {
        query = new URL(request.url, "http://a").searchParams;
        response.writeHead(status).end(body);
    });
    const appliance = new ArchiverAppliance(url + "/retrieval");
    const request = () => appliance.requestArchiveData("A:B", 0, 1000, true);

    body = reply([sample(1, 5)]);
    assert.deepEqual(await request(), [[1500], [5]]);
    assert.equal(query.get("pv"), "optimized_3000(A:B)");
    assert.equal(query.get("to"), "1970-01-01T00:00:01.000Z");

    // NaN is not JSON, and the value before it is not known any more
    body = `[{"meta":{"name":"PV"},"data":[{"secs":1,"nanos":0,"val":NaN},{"secs":2,"nanos":0,"val":7}]}]`;
    assert.deepEqual(await request(), [[1000, 2000], [NaN, 7]]);

    for (const wrong of ["[]", "{}", `[{"error":"x"}]`, "<html>"]) {
        body = wrong;
        assert.equal(await request(), undefined, wrong);
    }
    status = 500;
    body = reply([sample(1, 5)]);
    assert.equal(await request(), undefined);
    assert.equal(await appliance.requestArchiveData("A:B", NaN, 1000, true), undefined);
});

test("the archiver time limit covers the body of the reply", { timeout: 5000 }, async t => {
    const url = await serve(t, (_, response) => {
        response.writeHead(200);
        response.write("[");
    });
    const appliance = new ArchiverAppliance(url);
    appliance.fetchTimeOutMs = 50;
    assert.equal(await appliance.requestArchiveData("A:B", 0, 1000, true), undefined);
});

// ------------------------- Oracle -------------------------

/** A stand-in for the oracledb driver, which would need a database server. */
function oracle(t) {
    const db = { up: true, attempts: 0, connections: [], openCursors: 0, rows: [], columns: 6, queries: [], loginError: undefined };
    const connect = async () => {
        db.attempts++;
        if (db.loginError) throw db.loginError;
        if (!db.up) throw new Error("ORA-12541: no listener");
        const connection = {
            alive: true, closed: false,
            isHealthy: () => connection.alive,
            async ping() { if (!connection.alive) throw new Error("NJS-500: broken"); },
            async close() { connection.closed = true; if (!connection.alive) throw new Error("NJS-003: invalid connection"); },
            async execute(sql, binds) {
                db.queries.push({ sql, binds });
                if (!connection.alive) throw new Error("NJS-500: broken");
                if (db.hang) return new Promise(() => { });
                if (!sql.includes("BEGIN")) return { rows: binds.name === "PV" ? [[42]] : [] };
                db.openCursors++;
                let sent = false;
                return {
                    outBinds: {
                        out_param: {
                            metaData: Array(db.columns),
                            async getRows() {
                                if (db.fetchError) throw db.fetchError;
                                if (sent) return [];
                                sent = true;
                                return db.rows;
                            },
                            async close() { db.openCursors--; },
                        },
                    },
                };
            },
        };
        db.connections.push(connection);
        return connection;
    };
    const id = require.resolve("oracledb");
    const original = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports: { BIND_OUT: 1, CURSOR: 2, getConnection: options => (db.connectOptions = options, db.connectGate ?? Promise.resolve()).then(() => connect(options)) } };
    db.sql = new Sql({ userName: "user", password: "secret", connectionString: "a\\nb" });
    t.after(() => {
        db.sql.quit();
        if (original) require.cache[id] = original;
        else delete require.cache[id];
    });
    db.request = (name = "PV") => db.sql.requestArchiveData(name, 0, 5000);
    return db;
}
const time = new Date(1000);
const until = async isReady => {
    while (!isReady()) await new Promise(resolve => setTimeout(resolve, 2));
};

test("Oracle samples come from the float or the integer column, a gap begins at the others", async t => {
    const db = oracle(t), at = seconds => new Date(seconds * 1000);
    db.rows = [[at(1), 1, 1, null, 5.5, null], [at(2), 1, 1, 7, null, null], [at(3), 1, 1, null, null, "Archive_Off"], [at(4), 1, 1, null, NaN, null], [at(5), 1, 1, 0, null, null]];
    assert.deepEqual(await db.request(), [[1000, 2000, 3000, 4000, 5000], [5.5, 7, NaN, NaN, 0]]);
    db.columns = 9;
    const off = seconds => [-1, at(seconds), 5, 9, null, null, null, "Disconnected", 1];
    const bins = [[1, at(1), null, null, 1, 3, 2, null, 5], [2, at(3), null, null, 4, 6, 5, null, 5]];
    const expected = [[1000, 1000, 1000, 2000, 3000, 3000, 3000], [1, 3, 2, NaN, 4, 6, 5]];
    for (const rows of [[bins[0], off(2), bins[1]], [off(2), ...bins], [...bins, off(2)]]) {
        db.rows = rows;
        assert.deepEqual(await db.request(), expected);
    }
    // a row without a time cannot be used
    db.rows = [bins[0], [2, new Date(NaN), null, null, 4, 6, 5, null, 5]];
    assert.deepEqual(await db.request(), [[1000, 1000, 1000], [1, 3, 2]]);
    // nothing to draw, and it must not replace the data of another archive
    db.rows = [off(1), off(2)];
    assert.deepEqual(await db.request(), [[], []]);
    assert.equal(db.openCursors, 0);
});

test("samples with the same time are not taken for a time bin", async t => {
    const db = oracle(t), at = ms => new Date(ms);
    db.rows = [[at(1000), 1, 1, 6, null, null], [at(1000), 1, 1, 9, null, null], [at(1000), 1, 1, 7, null, null], [at(2000), 1, 1, 12, null, null]];
    const raw = await db.request();
    db.columns = 9;
    db.rows = [[1, at(1000), null, null, 6, 9, 7, null, 5], [2, at(2000), null, null, 12, 12, 12, null, 1]];
    const bins = await db.request();
    const { convertArchiveData } = new ArchiverAppliance("a");
    const element = val => ({ ...sample(1, val), nanos: 0 });
    for (const [name, [times, values], expected] of [
        ["Oracle", raw, [6, 9, 7, 12]], ["Oracle, time bins", bins, [7, 12]],
        ["appliance", convertArchiveData({ data: [6, 9, 7].map(element) }), [6, 9, 7]], ["appliance, time bin", convertArchiveData({ data: [element([7, 1, 6, 9, 5])] }), [7]],
        ["appliance, a gap that ends at once", convertArchiveData({ data: [6, null, 7].map(element) }), [6, NaN, 7]],
    ]) {
        assert.ok(times.every((time, index) => Math.abs(time - (values[index] === 12 ? 2000 : 1000)) < 0.01), `${name}: ${times}`);
        // the exported data has the last value of each time
        assert.deepEqual(values.filter((_, index) => times[index] !== times[index + 1]), expected, name);
    }
    // the queue does not keep the data
    assert.equal(await db.sql._lastRequest, undefined);
});

test("the channel name is not part of the Oracle query text, an unknown channel has no data", async t => {
    const db = oracle(t);
    const name = "X' OR '1'='1";
    assert.equal(await db.request(name), undefined);
    assert.equal(db.queries.length, 1);
    assert.equal(db.queries[0].binds.name, name);
    assert.ok(!db.queries[0].sql.includes(name));
});

test("a lost Oracle connection is replaced and the request is repeated", async t => {
    const db = oracle(t);
    db.rows = [[time, 1, 1, null, 1, null]];
    assert.deepEqual(await db.request(), [[1000], [1]]);
    db.connections[0].alive = false;
    assert.deepEqual(await Promise.all([db.request(), db.request()]), [[[1000], [1]], [[1000], [1]]]);
    assert.equal(db.connections.length, 2);
    assert.ok(db.connections[0].closed);
});

test("an Oracle query error keeps the connection and closes the cursor", async t => {
    const db = oracle(t);
    db.fetchError = new Error("ORA-01555: snapshot too old");
    assert.equal(await db.request(), undefined);
    assert.equal(await db.request(), undefined);
    assert.equal(db.connections.length, 1);
    assert.ok(!db.connections[0].closed);
    assert.equal(db.openCursors, 0);
});

test("Oracle is connected later when it was down at the start, but not at each request", async t => {
    const db = oracle(t);
    db.up = false;
    db.rows = [[time, 1, 1, null, 1, null]];
    assert.equal(await db.request(), undefined);
    db.up = true;
    assert.equal(await db.request(), undefined);
    assert.equal(db.attempts, 1);
    db.sql._nextConnectTime = 0;
    assert.deepEqual(await db.request(), [[1000], [1]]);
    assert.equal(db.attempts, 2);
});

test("a refused Oracle login is not repeated, it could lock the account", async t => {
    const db = oracle(t);
    db.loginError = Object.assign(new Error("ORA-01017: invalid credential"), { code: "ORA-01017" });
    assert.equal(await db.request(), undefined);
    db.sql._nextConnectTime = 0;
    assert.equal(await db.request(), undefined);
    assert.equal(db.attempts, 1);
});

test("an Oracle server that does not answer blocks neither the request nor the next one", { timeout: 5000 }, async t => {
    const db = oracle(t);
    db.sql.noAnswerTimeoutMs = 50;
    db.rows = [[time, 1, 1, null, 1, null]];
    db.hang = true;
    assert.equal(await db.request(), undefined);
    assert.ok(db.connections[0].closed);
    db.hang = false;
    assert.deepEqual(await db.request(), [[1000], [1]]);
});

test("an Oracle connection that arrives after quit is closed", async t => {
    const db = oracle(t);
    let open;
    db.connectGate = new Promise(resolve => open = resolve);
    // the driver is loaded asynchronously
    await new Promise(setImmediate);
    db.sql.quit();
    open();
    assert.equal(await db.request(), undefined);
    assert.deepEqual(db.connections.map(connection => connection.closed), [true]);
});

test("an Oracle login without an answer is given up, a connection that comes later is closed", { timeout: 5000 }, async t => {
    const db = oracle(t);
    db.rows = [[time, 1, 1, null, 1, null]];
    // the first attempt has started already
    await db.request();
    db.connections[0].alive = false;
    db.sql.connectTimeLimitMs = 20;
    let answer;
    db.connectGate = new Promise(resolve => { answer = resolve; });
    assert.equal(await db.request(), undefined);
    assert.ok(db.connectOptions.connectTimeout > 0);

    db.connectGate = undefined;
    db.sql._nextConnectTime = 0;
    assert.deepEqual(await db.request(), [[1000], [1]]);
    const used = db.connections.at(-1);
    answer();
    await until(() => db.connections.length === 3);
    await until(() => db.connections[2].closed);
    assert.ok(!used.closed);
    assert.deepEqual(await db.request(), [[1000], [1]]);
});

test("a login that Oracle refuses after the time limit is not tried again", { timeout: 5000 }, async t => {
    const db = oracle(t);
    await db.request();
    db.connections[0].alive = false;
    db.sql.connectTimeLimitMs = 20;
    let answer;
    db.connectGate = new Promise(resolve => { answer = resolve; });
    db.loginError = Object.assign(new Error("ORA-01017: invalid username/password"), { code: "ORA-01017" });
    assert.equal(await db.request(), undefined);
    answer();
    await until(() => db.attempts === 2);
    db.sql._nextConnectTime = 0;
    assert.equal(await db.request(), undefined);
    assert.equal(db.attempts, 2);
});
