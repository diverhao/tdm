// What the log of a long run says: node tests/long-run/report.cjs <folder> [--from <minutes>]
// It leaves out the first part of the run, when everything is used for the first time.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { parseArgs } = require("node:util");

const { positionals: [folder], values } = parseArgs({ allowPositionals: true, options: { from: { type: "string" } } });
const entries = readFileSync(join(folder, "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
const of = kind => entries.filter(entry => entry.kind === kind);
const end = entries.at(-1).t;
const from = values.from === undefined ? Math.min(1800, end / 4) : Number(values.from) * 60;
const MB = 2 ** 20;

/** Growth in one hour, from a straight line through all points, and the first and last level (the middle one of some values) */
function trend(points) {
    const late = points.filter(([t, value]) => t >= from && Number.isFinite(value));
    if (late.length < 3) return undefined;
    const mean = index => late.reduce((sum, point) => sum + point[index], 0) / late.length;
    const [t0, v0] = [mean(0), mean(1)];
    const slope = late.reduce((sum, [t, v]) => sum + (t - t0) * (v - v0), 0) / late.reduce((sum, [t]) => sum + (t - t0) ** 2, 0);
    const middle = list => list.map(([, value]) => value).sort((a, b) => a - b)[Math.floor(list.length / 2)];
    const part = Math.max(3, Math.floor(late.length / 8));
    return { first: middle(late.slice(0, part)), last: middle(late.slice(-part)), perHour: slope * 3600, max: Math.max(...late.map(([, value]) => value)) };
}

const print = (name, unit, points, digits = 1) => {
    const result = trend(points);
    if (result === undefined) return;
    const text = value => (value / unit).toFixed(digits).padStart(9);
    console.log(`${name.padEnd(26)}${text(result.first)}${text(result.last)}${text(result.perHour)}${text(result.max)}`);
};
const head = title => console.log(`\n${title.padEnd(26)}${["start", "end", "per hour", "highest"].map(text => text.padStart(9)).join("")}`);
/** All series of a kind of numbers, by name */
const series = (kind, get) => {
    const all = new Map();
    for (const entry of of(kind)) for (const [name, value] of Object.entries(get(entry) ?? {})) all.set(name, [...(all.get(name) ?? []), [entry.t, value]]);
    return all;
};

console.log(`${(end / 3600).toFixed(2)} h, trends from minute ${Math.round(from / 60)}`);
const count = (kind, test = () => true) => of(kind).filter(test).length;
console.log(`${count("open")} displays opened, ${count("write")} writes, ${count("outage")} outages, ${count("disconnect")} lost connections, ${count("wake")} times asleep`);
const checks = of("check");
console.log(`${checks.length} checks of values, ${checks.reduce((sum, { checked }) => sum + checked, 0)} values, ${checks.reduce((sum, { wrong }) => sum + wrong, 0)} wrong; ${count("compare")} comparisons of windows`);

head("Memory of processes [MB]");
const memory = entry => {
    const result = {};
    for (const { type, memory, names } of entry.processes) {
        const name = type === "Tab" ? (names.length === 0 ? undefined : names.join("+")) : type === "Browser" ? "MAIN PROCESS" : `${type} process`;
        if (name !== undefined && !/^other$/.test(name)) result[name] = (result[name] ?? 0) + memory;
    }
    result.ALL = entry.processes.reduce((sum, { memory }) => sum + memory, 0);
    return result;
};
for (const [name, points] of series("minute", memory)) print(name, MB, points, 0);

head("Heap after collection [MB]");
print("MAIN PROCESS", MB, of("memory").map(entry => [entry.t, entry.main.heapUsed]), 2);
for (const [name, points] of series("memory", ({ pages }) => Object.fromEntries(Object.entries(pages).map(([name, { heap }]) => [name, heap])))) print(name, MB, points, 2);

head("Nodes of pages");
for (const [name, points] of series("memory", ({ pages }) => Object.fromEntries(Object.entries(pages).map(([name, { nodes }]) => [name, nodes])))) print(name, 1, points, 0);
head("Event listeners of pages");
for (const [name, points] of series("memory", ({ pages }) => Object.fromEntries(Object.entries(pages).map(([name, { listeners }]) => [name, listeners])))) print(name, 1, points, 0);

head("Main process");
for (const [name, points] of series("minute", ({ windows, files, channels, external, resources, sizes }) => ({ windows, files, channels, external, ...resources, ...sizes }))) print(name, 1, points, 0);

head("Processor [% of one core]");
const usage = new Map();
let previous, numEnded = 0;
for (const entry of of("minute")) {
    // another process can get the same number later
    const now = new Map(entry.processes.map(({ pid, created, type, cpu, names }) => [`${pid} ${created}`, { cpu, name: type === "Tab" ? names.join("+") : type === "Browser" ? "MAIN PROCESS" : `${type} process` }]));
    if (previous !== undefined) {
        const total = {};
        for (const id of previous.now.keys()) if (!now.has(id)) numEnded++;
        for (const [id, { cpu, name }] of now) {
            // a new process has used all of its time since the last measurement
            const percent = (cpu - (previous.now.get(id)?.cpu ?? 0)) / (entry.t - previous.t) * 100;
            total.ALL = (total.ALL ?? 0) + percent;
            if (name !== "" && name !== "other") total[name] = (total[name] ?? 0) + percent;
        }
        for (const [name, percent] of Object.entries(total)) usage.set(name, [...(usage.get(name) ?? []), [entry.t, percent]]);
    }
    previous = { t: entry.t, now };
}
for (const [name, points] of usage) print(name, 1, points);
if (numEnded > 0) console.log(`ALL is a little more: ${numEnded} processes ended between two measurements, and nobody knows what they used after the last one.`);

head("Speed [ms]");
const names = [...new Set(of("open").map(({ name }) => name))];
for (const name of names) {
    print(`open ${name}`, 1, of("open").filter(entry => entry.name === name && entry.t > 60).map(entry => [entry.t, entry.milliseconds]), 0);
    print(`  its values`, 1, of("open").filter(entry => entry.name === name && entry.t > 60 && entry.values !== undefined).map(entry => [entry.t, entry.values]), 0);
}
print("write to IOC", 1, of("write").map(({ t, written }) => [t, written]), 0);
print("write to display", 1, of("write").map(({ t, visible }) => [t, visible]), 0);
for (const kind of ["restart", "frozen"]) {
    print(`${kind}: noticed [s]`, 1, of("outage").filter(({ name }) => name === kind).map(({ t, noticed }) => [t, noticed]));
    print(`${kind}: back [s]`, 1, of("outage").filter(({ name }) => name === kind).map(({ t, back }) => [t, back]));
}
print("slowest page", 1, of("minute").map(({ t, frames }) => [t, Math.max(...Object.values(frames))]), 0);

const faults = Map.groupBy(of("fault"), ({ what }) => what);
console.log(`\n${count("fault")} FAULTS`);
for (const [what, list] of faults) console.log(`${String(list.length).padStart(6)}  ${what}\n          first after ${Math.round(list[0].t / 60)} min: ${JSON.stringify(list[0]).slice(0, 700)}`);
const problems = of("problems").at(-1)?.kinds;
console.log("\nLines of the log of TDM");
for (const [kind, number] of Object.entries(problems ?? Object.fromEntries(of("problem").map(({ line }) => [line, 1]))).slice(0, 40)) console.log(`${String(number).padStart(6)}  ${kind.slice(0, 220)}`);
