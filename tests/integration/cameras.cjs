// Cameras (MJPEG) that break off or do not answer: the old picture goes away, and the video comes back by itself.
const assert = require("node:assert/strict");
const { nativeImage } = require("electron");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { built } = require("../support/main.cjs");
const { HiddenDisplay, delay, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { CameraStreams } = built("mainProcess/mainProcess/CameraStreams");

const createJpeg = (red, green, blue) =>
    nativeImage.createFromBitmap(Buffer.alloc(40 * 30 * 4, Buffer.from([blue, green, red, 255])), { width: 40, height: 30 }).toJPEG(90);

/** Cameras that send pictures until their stream is ended. They have the names "end", "reset", "moved" and "starting". */
async function createCameras() {
    const pictures = { red: createJpeg(255, 0, 0), green: createJpeg(0, 200, 0) };
    const cameras = { color: "red", requests: [], streams: new Map() };
    cameras.server = createServer((request, response) => {
        cameras.requests.push(request.url);
        if (request.url === "/moved.mjpeg") return response.writeHead(302, { Location: "/address.mjpeg" }).end();
        if (request.url === "/starting.mjpeg" && cameras.color === "red") return response.writeHead(503).end();
        response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
        const send = () => {
            const picture = pictures[cameras.color];
            response.write(Buffer.concat([Buffer.from(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${picture.length}\r\n\r\n`), picture, Buffer.from("\r\n")]));
        };
        send();
        const timer = setInterval(send, 20);
        cameras.streams.set(response, request.url);
        response.on("close", () => {
            clearInterval(timer);
            cameras.streams.delete(response);
        });
    });
    cameras.server.listen(0, "127.0.0.1");
    await once(cameras.server, "listening");
    return cameras;
}

runWithElectron("Cameras", async () => {
    const cameras = await createCameras();
    const display = await HiddenDisplay.open();
    display.agent.getDisplayWindowLifeCycleManager().setBrowserWindow(display.window);
    new CameraStreams(display.ioc.main).startToListen();

    // two widgets show the same camera
    const names = ["end", "end", "reset", "moved", "starting"];
    const widgets = names.map((name, i) => widget("Media", `Media_${i}`, {
        place: [10 + 130 * i, 10, 120, 90], text: { fileName: `http://127.0.0.1:${cameras.server.address().port}/${name}.mjpeg` },
    }));
    const [outline] = await display.shownColors(["rgb(200, 0, 200)"]);
    const isOutline = (...color) => color.every((value, i) => Math.abs(value - outline[i]) < 30);
    /** The colors of the videos, with "?" for the outline of a widget that is not connected */
    const readVideos = async () => {
        const picture = await display.picture();
        return names.map((_, i) => {
            const [red, green, blue] = picture.color(70 + 130 * i, 55);
            const color = red > 150 && green < 90 ? "red" : green > 120 && red < 120 && blue < 120 ? "green" : "";
            return color + (picture.find({ x: 5 + 130 * i, y: 5, width: 130, height: 6 }, isOutline).length > 10 ? "?" : "");
        }).join();
    };
    const untilShown = async (expected, timeout) => {
        let shown;
        await display.until(expected, async () => (shown = await readVideos()) === expected, timeout)
            .catch(error => { throw new Error(`${error.message}\nshown: ${shown}`); });
    };

    // the end of the streams in the first display is not the end of the same cameras in the second one
    for (let i = 0; i < 2; i++) {
        await display.load(widgets, { canvas: { width: 700, height: 200 } });
        await untilShown("red,red,red,red,?");
    }
    await delay(300);
    assert.equal(await readVideos(), "red,red,red,red,?");

    const breakOff = () => {
        for (const [response, url] of cameras.streams) {
            if (url === "/reset.mjpeg") response.socket.resetAndDestroy();
            else response.end();
        }
    };
    breakOff();
    await untilShown("?,?,?,?,?");
    if (process.env.PICTURE) (await display.picture()).save(process.env.PICTURE);
    cameras.color = "green";
    await untilShown("green,green,green,green,green");

    // nobody asks for the video after the display is closed
    breakOff();
    await untilShown("?,?,?,?,?");
    await display.load([]);
    cameras.requests.length = 0;
    await delay(5500);
    assert.deepEqual([cameras.requests, cameras.streams.size], [[], 0]);

    display.close();
    cameras.server.close();
});
