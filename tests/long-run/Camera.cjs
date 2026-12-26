// A network camera (MJPEG). It ends the stream after some minutes, as cameras do when they start again.
const { createServer } = require("node:http");
const { once } = require("node:events");

/** A red picture of 8 x 8 pixels */
const picture = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCKALXj/9k=", "base64");

class Camera {
    /** Number of windows that get the stream now */
    viewers = 0;
    _streams = new Set();

    constructor() {
        this._part = Buffer.concat([Buffer.from(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${picture.length}\r\n\r\n`), picture, Buffer.from("\r\n")]);
        this._server = createServer((_, response) => {
            response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
            this.viewers++;
            this._streams.add(response);
            const timer = setInterval(() => response.write(this._part), 100);
            response.on("close", () => {
                clearInterval(timer);
                this._streams.delete(response);
                this.viewers--;
            });
        });
    }

    async start() {
        this._server.listen(0, "127.0.0.1");
        await once(this._server, "listening");
        return `http://127.0.0.1:${this._server.address().port}/camera.mjpeg`;
    }

    /** @param isClean false: the connection breaks */
    restart(isClean) {
        for (const response of this._streams) {
            if (isClean) response.end();
            else response.socket.resetAndDestroy();
        }
    }
}

module.exports = { Camera };
