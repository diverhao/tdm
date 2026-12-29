const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openWindow } = require("./support/browser-window.cjs");

globalThis.MouseEvent ??= class {};

function openPackets(t, type) {
    const { page, get, loadTool, receive, take, tick } = openWindow(t);
    const tool = get(loadTool(type, { EPICS_CA_SERVER_PORT: 5064, EPICS_CA_REPEATER_PORT: 5065 }));
    let next = 0;
    return {
        page,
        add(count) {
            const data = Array.from({ length: count }, () => {
                const index = next++;
                return {
                    msSinceEpoch: Date.now(), channelName: type === "Casw" ? "" : `SR:${index}`,
                    ip: `192.0.2.${1 + index % 2}`, port: 5100 + index,
                };
            });
            receive(type === "Casw" ? "ca-sw-data" : "ca-snooper-data", { data });
            tick(100);
        },
        filter: ip => page.enter(page.inputOf("IP:"), ip),
        savedPorts() {
            tool.mouseRightButtonDownContextMenuActions["Save selected data"]();
            return take("save-data-to-file").at(-1)?.data.map(packet => packet.port) ?? [];
        },
    };
}

for (const type of ["Casw", "CaSnooper"]) {
    test(`${type} selects only the visible packets in a Shift range, even after clearing the filter`, t => {
        const { page, add, filter, savedPorts } = openPackets(t, type);
        add(7);
        for (const [first, last] of [["5100", "5106"], ["5106", "5100"]]) {
            filter("192.0.2.1");
            page.click(first);
            page.click(last, { shiftKey: true });
            assert.deepEqual(savedPorts(), [5100, 5102, 5104, 5106]);
            filter("");
            assert.deepEqual(savedPorts(), [5100, 5102, 5104, 5106]);
        }

        // A packet selected explicitly is still selected after being hidden and shown.
        page.click("5101", { ctrlKey: true });
        filter("192.0.2.1");
        assert.deepEqual(savedPorts(), [5100, 5102, 5104, 5106]);
        filter("");
        assert.deepEqual(savedPorts(), [5100, 5102, 5104, 5106, 5101]);
    });

    test(`${type} keeps a filtered Shift range with the packets across a buffer drop and a pending redraw`, t => {
        const { page, add, filter, savedPorts } = openPackets(t, type);
        page.enter(page.inputOf("Number of entries:"), "11");
        add(11);
        filter("192.0.2.1");
        page.click("5102");
        const last = page.find("5108");
        page.act(() => {
            add(1);
            page.click(last, { shiftKey: true });
        });
        assert.deepEqual(savedPorts(), [5102, 5104, 5106, 5108]);
        add(2);
        filter("");
        assert.deepEqual(savedPorts(), [5104, 5106, 5108]);
    });
}
