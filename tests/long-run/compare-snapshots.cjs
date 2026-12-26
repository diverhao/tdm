// What a program holds now and did not hold before: node tests/long-run/compare-snapshots.cjs <early> <late>
// Both files are heap snapshots. It lists the kinds of objects that have grown in number or in size.
const { readFileSync } = require("node:fs");

function count(file) {
    const { snapshot: { meta }, nodes, strings } = JSON.parse(readFileSync(file, "utf8"));
    const fields = meta.node_fields, size = fields.length, types = meta.node_types[0];
    const [type, name, selfSize] = ["type", "name", "self_size"].map(field => fields.indexOf(field));
    const kinds = new Map();
    for (let i = 0; i < nodes.length; i += size) {
        const kind = types[nodes[i + type]];
        // every text and number has another name
        const key = ["string", "concatenated string", "sliced string", "number", "bigint"].includes(kind) ? kind : `${kind} ${strings[nodes[i + name]].slice(0, 80)}`;
        const entry = kinds.get(key) ?? { number: 0, bytes: 0 };
        entry.number++;
        entry.bytes += nodes[i + selfSize];
        kinds.set(key, entry);
    }
    return kinds;
}

const [early, late] = process.argv.slice(2, 4).map(count);
const rows = [...late].map(([key, { number, bytes }]) => {
    const before = early.get(key) ?? { number: 0, bytes: 0 };
    return { key, number, added: number - before.number, bytes: bytes - before.bytes };
});
const total = kinds => [...kinds.values()].reduce((sum, { bytes }) => sum + bytes, 0);
console.log(`${(total(early) / 2 ** 20).toFixed(1)} MB before, ${(total(late) / 2 ** 20).toFixed(1)} MB after`);
console.log("   added  of number     added kB  kind");
for (const { key, number, added, bytes } of rows.sort((a, b) => b.bytes - a.bytes).slice(0, 30)) {
    console.log(`${String(added).padStart(8)}${String(number).padStart(11)}${(bytes / 1024).toFixed(1).padStart(13)}  ${key}`);
}
