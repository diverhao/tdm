const assert = require("node:assert/strict");
const { test } = require("node:test");

// The widget modules read the page address and the fonts when they are loaded.
globalThis.window = { location: { href: "http://localhost/DisplayWindow.html", pathname: "/DisplayWindow.html", search: "", host: "localhost" }, addEventListener() {} };
globalThis.document = { fonts: { add() {} }, addEventListener() {}, createElement: () => ({ style: {} }) };
globalThis.FontFace = class { load() { return Promise.resolve(this); } };

const definitions = require("../dist/common/types/type_widget_tdl");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
require("../dist/rendererProcess/helperWidgets/Root/Root");

test("a missing color does not hide an item", () => {
    for (const type of ["ChoiceButton", "ComboBox", "RadioButton"]) {
        const { [type]: Widget } = require(`../dist/rendererProcess/widgets/${type}/${type}`);
        const defaultTdl = definitions[`default${type}Tdl`];
        const create = tdl => new Widget(normalizeWidgetTdl({ ...defaultTdl, ...tdl }));

        const [first, second] = defaultTdl.itemColors;
        const widget = create({ itemNames: ["A", "B", "C", "D"], itemValues: [0, 1, 2, 3], itemColors: [first, second] });
        assert.deepEqual(widget.getItemNames(), ["A", "B", "C", "D"], type);
        assert.deepEqual(widget.getItemValues(), [0, 1, 2, 3]);
        assert.deepEqual(widget.getItemColors(), [first, second, first, first]);

        // names and values still belong together
        const short = create({ itemNames: ["A", "B", "C"], itemValues: [5, 6], itemColors: ["red", "green", "blue"] });
        assert.deepEqual([short.getItemNames(), short.getItemValues(), short.getItemColors()], [["A", "B"], [5, 6], ["red", "green"]]);
    }
});
