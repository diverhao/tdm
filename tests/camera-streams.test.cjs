const { test } = require("node:test");
const assert = require("node:assert/strict");
const { requestListeners } = require("./support/electron.cjs");
const { CameraStreams } = require("../dist/mainProcess/mainProcess/CameraStreams");
const { DisplayWindowAgent } = require("../dist/mainProcess/windows/DisplayWindow/DisplayWindowAgent");
const { verifyIpcMainProcToDispWinEvent } = require("../dist/common/types/IpcEventArgType");

const stream = { "content-type": ["multipart/x-mixed-replace; boundary=frame"] };
const picture = { "Content-Type": ["image/jpeg"] };

test("a window is told when a stream in its page has ended", () => {
    const sent = [];
    const createWindow = (id, isClosed = false) => Object.assign(Object.create(DisplayWindowAgent.prototype), {
        getBrowserWindow: () => ({ isDestroyed: () => isClosed, get webContents() { assert.ok(!isClosed); return { id }; } }),
        sendFromMainProcess: (event, data) => { verifyIpcMainProcToDispWinEvent(event, data); sent.push([id, event, data.url]); },
    });
    const agents = { "0": { getBrowserWindow: () => undefined }, "0-1": createWindow(1), "0-2": createWindow(2), "0-3": createWindow(3, true) };
    new CameraStreams({ getWindowAgentsManager: () => ({ getAgents: () => agents }) }).startToListen();
    const { onHeadersReceived, onBeforeRedirect, onCompleted, onErrorOccurred } = requestListeners;
    const take = () => sent.splice(0);
    const url = "http://cam/a.mjpeg";

    // the browser must not keep the end of a stream
    const headers = responseHeaders => { let result; onHeadersReceived({ responseHeaders }, value => result = value); return result; };
    assert.deepEqual(headers(stream), { responseHeaders: { ...stream, "Cache-Control": ["no-store"] } });
    assert.deepEqual([headers(picture), headers(undefined)], [{}, {}]);

    onCompleted({ id: 1, url, webContentsId: 2, statusCode: 200, responseHeaders: stream });
    assert.deepEqual(take(), [[2, "video-stream-ended", url]]);
    // this picture is complete
    onCompleted({ id: 2, url, webContentsId: 1, statusCode: 200, responseHeaders: picture });
    // the page has closed the stream
    for (const error of ["net::ERR_ABORTED", "net::ERR_FAILED"]) onErrorOccurred({ id: 4, url, webContentsId: 1, error });
    assert.deepEqual(take(), []);
    onErrorOccurred({ id: 5, url, webContentsId: 1, error: "net::ERR_CONNECTION_RESET" });
    assert.deepEqual(take(), [[1, "video-stream-ended", url]]);

    // the page knows only the address that it has asked for
    onBeforeRedirect({ id: 6, url, redirectURL: "https://cam/a.mjpeg" });
    onBeforeRedirect({ id: 6, url: "https://cam/a.mjpeg", redirectURL: "https://cam/b" });
    onErrorOccurred({ id: 6, url: "https://cam/b", webContentsId: 1, error: "net::ERR_CONNECTION_REFUSED" });
    onErrorOccurred({ id: 7, url: "https://cam/c", webContentsId: 1, error: "net::ERR_CONNECTION_REFUSED" });
    assert.deepEqual(take().map(([, , url]) => url), [url, "https://cam/c"]);
});
