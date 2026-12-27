// The complete TDM in a test must not ask the network of the control room for a PV, whatever is in its settings.
const { Socket } = require("node:dgram");

// 224.0.0.128: the group in which the PVA programs of one computer talk with each other, it is only used on 127.0.0.1
const isOwnAddress = address => /^(::ffff:)?127\.\d+\.\d+\.\d+$|^::1$|^localhost$|^224\.0\.0\.128$/.test(address);

/** @returns the address for a call of Socket.send(message[, offset, length][, port[, address]][, callback]) */
function findAddress(socket, [, ...args]) {
    const address = args.find(arg => typeof arg === "string");
    if (address !== undefined) return address;
    try {
        return socket.remoteAddress().address;
    } catch {
        // the socket is not connected, Node takes the address of this computer
        return "127.0.0.1";
    }
}

/**
 * From now on UDP messages reach only this computer.
 *
 * @param onRefused gets the address of a message that was not sent
 */
function keepOnThisComputer(onRefused) {
    const { send } = Socket.prototype;
    Socket.prototype.send = function (...args) {
        const address = findAddress(this, args);
        if (isOwnAddress(address)) return send.apply(this, args);
        onRefused(address);
        const callback = args.at(-1);
        if (typeof callback === "function") process.nextTick(callback, new Error(`This test sends nothing to ${address}.`));
    };
}

module.exports = { keepOnThisComputer };
