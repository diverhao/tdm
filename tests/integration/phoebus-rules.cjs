// A Phoebus display with rules and macros that is converted and opened in a hidden window, together with the displays
// that it embeds. Its PVs change, get alarms and go away. The colors that are drawn must be those of real Phoebus.
const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");
const { built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { FileReader } = built("mainProcess/file/FileReader");

const colors = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], white: [255, 255, 255], gray: [128, 128, 128] };
const color = name => { const [red, green, blue] = colors[name]; return `<color red="${red}" green="${green}" blue="${blue}"/>`; };
const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const rule = (property, cases, ...pvNames) => `<rules><rule name="r" prop_id="${property}" out_exp="false">${cases.map(([expression, value]) => (
    `<exp bool_exp="${escape(expression)}"><value>${value}</value></exp>`)).join("")}${pvNames.map(name => `<pv_name>${escape(name)}</pv_name>`).join("")}</rule></rules>`;
const widget = (type, [x, y, width, height], content) => `<widget type="${type}" version="3.0.0"><x>${x}</x><y>${y}</y><width>${width}</width><height>${height}</height>${content}</widget>`;
const rectangle = (place, name, content = "") => widget("rectangle", place, `<line_width>0</line_width><background_color>${color(name)}</background_color>${content}`);
const group = (place, content) => widget("group", place, `<style>3</style><transparent>true</transparent>${content}`);
const display = content => `<display version="2.0.0"><width>600</width><height>300</height>${content}</display>`;

const size = 30;
/** The cells of a table, 50 pixels wide. Each has a name and the content of a widget at this place. */
const cells = {
    // the first expression that is true, otherwise the color in the file
    order: place => rectangle(place, "gray", rule("background_color", [["pv0>10", color("red")], ["pv0>5", color("green")], ["true", color("blue")]], "$(P):NUM")),
    // the value in the file stays without a value of the PV, also here
    inverted: place => rectangle(place, "gray", rule("background_color", [["!(pv0==1)", color("red")]], "$(P):NUM")),
    bits: place => rectangle(place, "gray", rule("background_color", [["pvInt0&0x04==0x04", color("green")]], "$(P):NUM")),
    severity: place => rectangle(place, "gray", rule("background_color", [["pvSev0==2", color("red")], ["pvLegacySev0==2", color("green")]], "$(P):NUM")),
    text: place => rectangle(place, "gray", rule("background_color", [['pvStr0=="ON" && pv1>0', color("green")], ['pvStr0!="ON"', color("red")]], "$(P):TXT", "$(P):NUM")),
    enumeration: place => rectangle(place, "gray", rule("background_color", [["pv0==1", color("green")]], "$(P):ENUM")),
    pva: place => rectangle(place, "gray", rule("background_color", [["pv0==1", color("green")], ["pvSev0>0", color("red")]], "pva://$(P):PVA")),
    local: place => rectangle(place, "gray", rule("background_color", [["pv0==3", color("green")]], "loc://local<VLong>(3)")),
    // the widget inside is only visible if the group and itself are
    group: ([x, y]) => group([x - 5, y - 5, 45, 45], rule("visible", [["pv0==1", "true"], ["true", "false"]], "$(P):ENUM")
        + rectangle([5, 5, size, size], "red", rule("visible", [["pv0>5", "false"]], "$(P):NUM"))),
    file: place => widget("embedded", place, `<file>blue.bob</file><macros><Q>$(P)</Q></macros>${rule("file", [["pv0==1", "status.bob"]], "$(P):ENUM")}`),
    hidden: place => widget("embedded", place, `<file>blue.bob</file><visible>false</visible>${rule("visible", [["pv0==1", "true"]], "$(P):ENUM")}`),
};
const files = {
    "main.bob": display(`<macros><P>X</P></macros><background_color>${color("white")}</background_color>${
        group([0, 0, 600, 100], `<macros><P>$(P):1</P></macros>${Object.values(cells).map((create, index) => create([10 + 50 * index, 10, size, size])).join("")}`)}`),
    "blue.bob": display(rectangle([0, 0, size, size], "blue")),
    // a display with a rule that gets the name of its PV from the outer one
    "status.bob": display(rectangle([0, 0, size, size], "gray", rule("background_color", [["pv0>5", color("green")]], "$(Q):NUM"))),
};

runWithElectron("phoebus rules", async () => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-"));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
    const file = join(folder, "main.bob");
    const d = await HiddenDisplay.open({
        "ca://X:1:NUM": { value: 7, precision: 0 }, "ca://X:1:TXT": { type: "STRING", value: "ON" }, "ca://X:1:ENUM": { type: "ENUM", labels: ["Off", "On"], value: 1 },
        "pva://X:1:PVA": { type: "LONG", value: 1 },
    }, { width: 600, height: 300 });
    d.allowed.add("read-embedded-display-tdl");
    await d.load((await FileReader.readTdlFile(file)).tdl, { fileName: file });

    const nameOf = drawn => Object.keys(colors).find(name => colors[name].every((value, index) => Math.abs(value - drawn[index]) < 40)) ?? `${drawn}`;
    const read = async () => {
        await d.settle();
        const picture = await d.picture();
        // beside the center, where the outline of a missing PV does not reach
        return Object.fromEntries(Object.keys(cells).map((name, index) => [name, nameOf(picture.color(10 + 50 * index + size / 2, 10 + size / 2))]));
    };
    const check = async (description, expected) => {
        let drawn;
        await d.until(description, async () => {
            drawn = await read();
            return Object.entries(expected).every(([name, value]) => drawn[name] === value);
        }, 4000).catch(() => assert.deepEqual(drawn, { ...drawn, ...expected }, description));
    };

    await check("all PVs have values", {
        order: "green", inverted: "red", bits: "green", severity: "gray", text: "green", enumeration: "green", pva: "green", local: "green", group: "white", file: "green", hidden: "blue",
    });
    d.ioc.set("ca://X:1:NUM", { value: 1, severity: 2 });
    d.ioc.set("ca://X:1:TXT", { value: "OFF" });
    d.ioc.set("pva://X:1:PVA", { value: 0, severity: 1 });
    await check("other values and alarms", { order: "blue", inverted: "gray", bits: "gray", severity: "red", text: "red", pva: "red", group: "red", file: "gray" });
    d.ioc.set("ca://X:1:NUM", { value: 20, severity: 1 });
    d.ioc.set("ca://X:1:ENUM", { value: 0 });
    await check("the group and the embedded displays change", { order: "red", severity: "green", enumeration: "gray", group: "white", file: "blue", hidden: "white" });
    d.ioc.set("ca://X:1:NUM", { value: 1 });
    await check("the group stays invisible", { order: "blue", group: "white" });
    d.ioc.set("ca://X:1:ENUM", { value: 1 });
    await check("they come back", { group: "red", file: "gray", hidden: "blue" });
    d.ioc.set("ca://X:1:NUM", { value: 20 });
    for (const name of ["NUM", "TXT", "ENUM"]) d.ioc.disconnect(`ca://X:1:${name}`);
    d.ioc.disconnect("pva://X:1:PVA");
    await check("everything is as in the file without the PVs", {
        order: "gray", inverted: "gray", bits: "gray", severity: "gray", text: "gray", enumeration: "gray", pva: "gray", local: "green", group: "red", hidden: "white",
    });
    assert.deepEqual(d.problems, []);
    d.close();
    removeFolder(folder);
});
