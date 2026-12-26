const { createServer } = require("node:http");
const { once } = require("node:events");

/** Start a web server on a random loopback port. It is stopped at the end of the test. */
async function serve(t, handler) {
    const server = createServer(handler).listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });
    return `http://127.0.0.1:${server.address().port}`;
}

module.exports = { serve };
