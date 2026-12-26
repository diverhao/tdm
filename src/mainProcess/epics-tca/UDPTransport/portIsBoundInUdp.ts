import { createSocket } from "dgram";

/**
 * Check if a UDP port is used by any program on this computer.
 * 
 * It is done by trying to bind this port using reuseAddr = false option. 
 */
export const portIsBoundInUdp = async (port: number): Promise<boolean> => {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const socket = createSocket({ type: "udp4", reuseAddr: false });
    // a socket that cannot be bound must be closed, too
    socket.on("error", () => resolve(true));
    socket.on("listening", () => resolve(false));
    // to the wildcard address
    socket.bind({ port: port });
    const isBound = await promise;
    socket.close();
    return isBound;
}
