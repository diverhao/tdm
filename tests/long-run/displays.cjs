// The displays of the long run: many numbers, control panels with every kind of widget, plots, and displays that are
// linked with each other. The files are made from the definitions of TDM, and tell where the texts are that can be checked.
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { counts } = require("./records.cjs");

/**
 * @typedef {{ name: string, file: string, checks: { place: string, ioc: string, record: string, convert?: (text: string) => string, isLocal?: boolean }[] }} Display
 * place is "left,top" of a Text Update as it is in the style of its element. It shows the text of the record, or what
 * convert() makes of it. A local PV keeps its value when the IOC is away.
 */

class DisplayWriter {
    /**
     * @param definitions the default widgets, from common/types/type_widget_tdl
     * @param iocs names of the IOCs whose PVs are used
     */
    constructor(definitions, folder, iocs) {
        this.definitions = definitions;
        this.folder = folder;
        this.iocs = iocs;
        this.defaults = new Map(Object.values(definitions).filter(value => value?.style !== undefined && value.type !== undefined).map(value => [value.type, value]));
    }

    widget(type, [left, top, width, height], { pvs = [], style, text, ...fields } = {}) {
        const defaults = this.defaults.get(type);
        if (defaults === undefined) throw new Error("no widget " + type);
        const tdl = { ...structuredClone(defaults), channelNames: pvs, ...fields };
        Object.assign(tdl.style, { left, top, width, height }, style);
        Object.assign(tdl.text, text);
        return tdl;
    }

    /** @returns {Display} */
    save(name, widgets, { checks = [], macros = [], script = "", size } = {}) {
        const canvas = structuredClone(this.definitions.defaultCanvasTdl);
        Object.assign(canvas, { windowName: name, macros, script });
        const edge = (start, length) => Math.max(...widgets.map(({ style }) => style[start] + style[length])) + 10;
        Object.assign(canvas.style, { width: size?.[0] ?? edge("left", "width"), height: size?.[1] ?? edge("top", "height") });
        const tdl = { Canvas: canvas };
        widgets.forEach((widget, i) => {
            const key = widget.widgetKey || `${widget.type}_${i}`;
            tdl[key] = { ...widget, widgetKey: key, key };
        });
        const file = join(this.folder, name + ".tdl");
        writeFileSync(file, JSON.stringify(tdl));
        return { name, file, checks };
    }

    /** The PV of a record. Every third one is read with PV Access. */
    pv = (ioc, record, i) => `${i % 3 === 2 ? "pva://" : ""}LR:${ioc}:${record}`;

    /** A page full of numbers, states and texts. Every text is checked. */
    numbers(name, count, seed) {
        const columns = Math.ceil(Math.sqrt(count / 5)) + 4, width = 88, height = 15;
        const checks = [];
        const widgets = Array.from({ length: count }, (_, i) => {
            const place = [(i % columns) * width, Math.floor(i / columns) * height, width - 2, height - 1];
            const ioc = this.iocs[(i + seed) % this.iocs.length], n = i * 5 + seed * 331;
            const style = { fontSize: 10 };
            if (i % 10 === 0) return this.widget("Label", place, { style, text: { text: `Row ${i / 10}` } });
            if (i % 10 === 1) return this.widget("LED", place, { pvs: [this.pv(ioc, `B${n % counts.switches}`, n)] });
            if (i % 10 === 2) {
                const pv = this.pv(ioc, `N${n % counts.numbers}`, n);
                return this.widget("Rectangle", place, { rules: [{ id: "1", boolExpression: `[${pv}] > 50`, propertyName: "Fill Color", propertyValue: "rgba(255,160,0,1)" }] });
            }
            const record = i % 10 === 3 ? `E${n % counts.states}` : i % 10 === 4 ? `B${n % counts.switches}` : i % 10 === 5 ? `S${n % counts.texts}` : `N${n % counts.numbers}`;
            checks.push({ place: `${place[0]},${place[1]}`, ioc, record });
            return this.widget("TextUpdate", place, { pvs: [this.pv(ioc, record, n)], style });
        });
        return this.save(name, widgets, { checks });
    }

    /** One group of controls and indicators, as they are repeated on a panel */
    unit(left, top, ioc, n, checks) {
        const at = (x, y, width, height) => [left + x, top + y, width, height];
        const N = this.pv(ioc, `N${n % counts.numbers}`, n), k = n % counts.setpoints;
        const E = this.pv(ioc, `E${n % counts.states}`, n), B = this.pv(ioc, `B${n % counts.switches}`, n);
        const set = record => this.pv(ioc, `${record}${k}`, n);
        const style = { fontSize: 11 };
        const choices = { itemNames: ["Off", "Ramping", "On", "Trip"], itemValues: [0, 1, 2, 3], itemColors: ["grey", "yellow", "green", "red"].map(color => ({ grey: "rgba(128,128,128,1)", yellow: "rgba(255,255,0,1)", green: "rgba(0,200,0,1)", red: "rgba(255,0,0,1)" })[color]) };
        const rule = (boolExpression, propertyName, propertyValue) => [{ id: "1", boolExpression, propertyName, propertyValue }];
        const text = (x, y, record) => {
            checks.push({ place: `${left + x},${top + y}`, ioc, record });
            return this.widget("TextUpdate", at(x, y, 90, 16), { pvs: [this.pv(ioc, record, n)], style });
        };
        return [
            this.widget("Rectangle", at(0, 0, 590, 236), { text: { fillColor: "rgba(235,235,235,1)" } }),
            this.widget("Label", at(4, 2, 200, 16), { style, text: { text: `$(AREA) unit ${n} of ${ioc}` } }),
            text(4, 22, `N${n % counts.numbers}`), text(4, 42, `E${n % counts.states}`), text(4, 62, `S${n % counts.texts}`), text(4, 82, `B${n % counts.switches}`),
            this.widget("Tank", at(100, 22, 60, 100), { pvs: [N] }),
            this.widget("Thermometer", at(165, 22, 60, 100), { pvs: [N] }),
            this.widget("Meter", at(230, 22, 110, 100), { pvs: [N] }),
            this.widget("ScaledSlider", at(345, 22, 230, 50), { pvs: [set("AO")] }),
            this.widget("Spinner", at(345, 78, 70, 22), { pvs: [set("AO")], style }),
            this.widget("ThumbWheel", at(420, 78, 80, 40), { pvs: [set("LO")], style }),
            this.widget("TextEntry", at(505, 78, 70, 22), { pvs: [set("AO")], style }),
            this.widget("LED", at(4, 104, 20, 20), { pvs: [B] }),
            this.widget("LEDMultiState", at(28, 104, 20, 20), { pvs: [E], ...choices }),
            this.widget("ByteMonitor", at(52, 104, 44, 20), { pvs: [set("LO")] }),
            this.widget("BooleanButton", at(4, 130, 80, 24), { pvs: [set("BO")], style }),
            this.widget("CheckBox", at(90, 130, 80, 24), { pvs: [set("BO")], style }),
            this.widget("SlideButton", at(175, 130, 80, 24), { pvs: [set("BO")], style }),
            this.widget("ChoiceButton", at(260, 130, 200, 24), { pvs: [set("MO")], style, ...choices }),
            this.widget("ComboBox", at(465, 130, 110, 24), { pvs: [set("MO")], style, ...choices }),
            this.widget("RadioButton", at(4, 160, 250, 24), { pvs: [set("MO")], style, ...choices }),
            this.widget("TextSymbol", at(260, 160, 60, 24), { pvs: [E], style, ...choices }),
            this.widget("Symbol", at(325, 160, 24, 24), { pvs: [B] }),
            this.widget("ActionButton", at(355, 160, 90, 24), { style, text: { text: "Reset" }, actions: [{ type: "WritePV", label: "Reset", channelName: set("AO"), channelValue: "0", confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" }] }),
            this.widget("TextEntry", at(450, 160, 125, 24), { pvs: [set("SO")], style }),
            this.widget("Rectangle", at(4, 190, 60, 40), { rules: rule(`[${N}] > 50`, "Fill Color", "rgba(255,0,0,1)") }),
            this.widget("Arc", at(70, 190, 40, 40), { rules: rule(`[${N}] > 30 and [${N}] < 70`, "Invisible in Operation", true) }),
            this.widget("Polyline", at(116, 190, 100, 40), { pointsX: [0, 20, 50, 100], pointsY: [40, 5, 30, 0], rules: rule(`[${N}] > 80`, "Line Color", "rgba(255,0,0,1)") }),
            this.widget("Label", at(222, 190, 120, 18), { style, text: { text: "waiting" }, rules: rule(`[${E}] == 2`, "Text", "beam on") }),
            this.widget("TextUpdate", at(222, 212, 120, 18), { pvs: [`loc://count${k} = ${n}`], style }),
            this.widget("TextUpdate", at(350, 212, 120, 18), { pvs: [`glb://shared = 5`], style }),
            // nobody has this PV
            this.widget("TextUpdate", at(476, 212, 110, 18), { pvs: [`LR:NONE:P${n}`], style }),
        ];
    }

    /** A control panel with many units, three displays inside, a group with tabs, and rows of a repeater */
    panel(name, units, seed) {
        const checks = [], columns = 3;
        const widgets = [];
        for (let i = 0; i < units; i++) {
            const ioc = this.iocs[(i + seed) % this.iocs.length];
            widgets.push(...this.unit((i % columns) * 600, Math.floor(i / columns) * 245, ioc, i * 17 + seed * 101, checks));
        }
        const top = Math.ceil(units / columns) * 245;
        const macros = ["1", "2", "3"].map(n => [["N", n], ["IOC", this.iocs[seed % this.iocs.length]]]);
        widgets.push(this.widget("EmbeddedDisplay", [0, top, 400, 180], {
            displays: macros.map((macros, i) => ({ tdlFileName: "inner.tdl", name: `Pump ${i + 1}`, macros, isWebpage: false })),
        }));
        const text = (key, left, record) => ({ ...this.widget("TextUpdate", [left, top + 40, 120, 20], { pvs: [`LR:${this.iocs[0]}:${record}`] }), widgetKey: key });
        widgets.push(text("TextUpdate_tab1", 430, "N5"), text("TextUpdate_tab2", 430, "N6"));
        widgets.push(this.widget("Group", [420, top, 300, 120], {
            items: ["tab1", "tab2"].map(tab => ({ name: tab, backgroundColor: "rgba(255,255,255,1)", widgetKeys: [`TextUpdate_${tab}`] })),
        }));
        widgets.push({ ...this.widget("TextUpdate", [745, top + 5, 120, 20], { pvs: [`LR:${this.iocs[0]}:N$(ROW)`] }), widgetKey: "TextUpdate_row" });
        widgets.push(this.widget("Repeater", [740, top, 200, 180], { widgetKeys: ["TextUpdate_row"], widgetsMacros: ["10", "11", "12", "13"].map(row => [["ROW", row]]) }));
        return this.save(name, widgets, { checks, macros: [["AREA", "Linac"]] });
    }

    /**
     * Plots, a picture, and widgets that keep a history
     *
     * @param camera returns the address of the camera for a display
     */
    plots(name, seed, camera) {
        const checks = [];
        const ioc = i => this.iocs[(i + seed) % this.iocs.length];
        const yAxis = label => ({ ...structuredClone(this.definitions.defaultXYPlotYAxis), label });
        const plot = (i, left, top) => this.widget("XYPlot", [left, top, 480, 240], {
            pvs: [0, 1, 2].flatMap(k => ["", this.pv(ioc(i), `W${(i * 3 + k) % counts.waves}`, i)]), yAxes: [0, 1, 2].map(k => yAxis(`trace ${k}`)),
            xAxis: { ...structuredClone(this.defaults.get("XYPlot").xAxis), valMax: 1000 },
        });
        const widgets = [
            ...Array.from({ length: 6 }, (_, i) => plot(i, (i % 3) * 490, Math.floor(i / 3) * 250)),
            this.widget("Image", [0, 510, 480, 320], { pvs: [`pva://LR:${ioc(0)}:IMAGE`] }),
            this.widget("DataViewer", [490, 510, 480, 320], {
                pvs: [0, 1, 2, 3].map(k => this.pv(ioc(k), `N${k + seed}`, k)),
                yAxes: [0, 1, 2, 3].map(() => ({ ...structuredClone(this.definitions.defaultDataViewerYAxis), valMax: 100 })),
            }),
            this.widget("PvMonitor", [980, 510, 480, 200], { pvs: [this.pv(ioc(0), "N0", 0)] }),
            this.widget("Media", [980, 715, 150, 110], { text: { fileName: camera(name) } }),
        ];
        for (let i = 0; i < 16; i++) {
            const place = [i * 90, 840, 88, 16], record = `N${i * 3 + seed}`;
            checks.push({ place: `${place[0]},${place[1]}`, ioc: ioc(i), record });
            widgets.push(this.widget("TextUpdate", place, { pvs: [this.pv(ioc(i), record, i)], style: { fontSize: 11 } }));
        }
        return this.save(name, widgets, { checks });
    }

    /** A display with buttons that show another one in the same window */
    linked(name, others, ioc, seed) {
        const checks = [];
        const buttons = others.map((other, i) => this.widget("ActionButton", [i * 105, 0, 100, 26], {
            text: { text: other },
            actions: [{ type: "OpenDisplay", label: other, fileName: other + ".tdl", externalMacros: [["AREA", other]], useParentMacros: false, openInSameWindow: true }],
        }));
        const units = [0, 1, 2, 3].flatMap(i => this.unit((i % 2) * 600, 40 + Math.floor(i / 2) * 245, ioc, seed * 40 + i, checks));
        return this.save(name, [...buttons, ...units], { checks });
    }

    /** The widgets that the writer uses, with the value of the same PV beside them. */
    setpoints(name, ioc) {
        const rows = [["TextEntry", "AO1"], ["TextEntry", "SO1"], ["BooleanButton", "BO1"], ["CheckBox", "BO2"], ["Spinner", "AO3"], ["TextEntry", "LO1"], ["SlideButton", "BO3"], ["TextEntry", "pva://AO2"], ["TextEntry", "pva://SO2"]];
        const controls = rows.map(([type, name], i) => {
            const record = name.replace("pva://", "");
            return { type, record, left: 10, top: 10 + i * 40, width: 160, height: 28, pv: `${name.startsWith("pva") ? "pva://" : ""}LR:${ioc}:${record}` };
        });
        const widgets = controls.flatMap(({ type, left, top, width, height, pv }) => [
            this.widget(type, [left, top, width, height], { pvs: [pv] }),
            this.widget("TextUpdate", [200, top, 200, height], { pvs: [pv], text: { showUnit: false } }),
        ]);
        return { ...this.save(name, widgets), controls };
    }

    /** What the other displays need */
    inner() {
        return this.save("inner", [
            this.widget("Label", [5, 5, 150, 20], { text: { text: "Pump $(N)" } }),
            this.widget("TextUpdate", [5, 30, 150, 20], { pvs: ["LR:$(IOC):N$(N)"] }),
            this.widget("LED", [170, 30, 20, 20], { pvs: ["LR:$(IOC):B$(N)"] }),
            this.widget("Meter", [200, 5, 150, 130], { pvs: ["LR:$(IOC):N$(N)"] }),
        ], { size: [380, 150] });
    }

    /** A script runs together with this display: it doubles a changing number and writes it to a local PV and to the IOC. */
    scripted(name, ioc, clientModule) {
        const script = join(this.folder, name + ".js");
        writeFileSync(script, `
            const { workerData } = require("node:worker_threads");
            const { WsPvClient } = require(${JSON.stringify(clientModule)});
            const client = new WsPvClient(workerData);
            client.monitor("LR:${ioc}:N3", ({ value }) => {
                if (typeof value !== "number") return;
                client.put("loc://double", 2 * value);
                client.put("LR:${ioc}:AO30", value);
            });
        `);
        const withoutUnit = text => text.replace(/ .*/, "");
        const checks = [
            { place: "10,10", ioc, record: "N3", convert: withoutUnit },
            { place: "10,40", ioc, record: "N3", convert: text => (2 * parseFloat(text)).toFixed(2), isLocal: true },
            // the record has the number of the script
            { place: "10,70", ioc, record: "N3", convert: withoutUnit },
        ];
        return this.save(name, [
            this.widget("TextUpdate", [10, 10, 150, 20], { pvs: [`LR:${ioc}:N3`], text: { showUnit: false } }),
            this.widget("TextUpdate", [10, 40, 150, 20], { pvs: ["loc://double"], text: { format: "decimal", scale: 2 } }),
            this.widget("TextUpdate", [10, 70, 150, 20], { pvs: [`LR:${ioc}:AO30`], text: { showUnit: false } }),
        ], { checks, script });
    }
}

module.exports = { DisplayWriter };
