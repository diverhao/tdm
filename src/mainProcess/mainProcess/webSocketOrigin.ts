import type { IncomingHttpHeaders, IncomingMessage } from "http";
import { Log } from "../../common/Log";

/**
 * A browser lets every web page open a WebSocket to any server, also to 127.0.0.1. It only tells the server in the
 * Origin header where the page comes from. So each WebSocket server in TDM must check this header, otherwise a page
 * in the user's browser can write PVs and run commands.
 */

/**
 * IPC server in desktop mode: its clients are the windows of TDM, which are loaded from files. Programs
 * other than a browser send no origin.
 */
export const isDesktopWindowOrigin = (origin: string | undefined): boolean => {
    return origin === undefined || origin === "file://";
};

/**
 * PV server and opener server: their clients are scripts and other TDM instances.
 *
 * The WebSocket library for Python sends the address of the server as origin. No web page
 * has this origin, because these servers do not provide any page.
 */
export const isLocalProgramOrigin = (origin: string | undefined, serverPort: number | undefined): boolean => {
    return origin === undefined || origin === `http://127.0.0.1:${serverPort}` || origin === `http://localhost:${serverPort}`;
};

const loopbackHostNames = ["127.0.0.1", "localhost", "[::1]"];

// a page cannot add these headers to a WebSocket request, they come from a reverse proxy
const proxyHeaders = ["x-forwarded-for", "x-forwarded-proto", "x-real-ip", "x-forwarded-user", "forwarded", "via"];

/**
 * IPC server in web mode: the page must come from the same host as the WebSocket. This is only asked for a page without
 * the token of this server, see WebServer.isOwnPage(), for example one that was opened before the server was restarted.
 *
 * The public host name is in X-Forwarded-Host if a reverse proxy sets it, otherwise in Host.
 */
export const isWebPageOrigin = (headers: IncomingHttpHeaders): boolean => {
    const origin = headers["origin"];
    if (origin === undefined) {
        return true;
    }

    let page: URL;
    let server: URL;
    try {
        page = new URL(origin);
        if (page.protocol !== "http:" && page.protocol !== "https:") {
            return false;
        }
        // it may be a list if there are several proxies, the first one is the public host
        const host = `${headers["x-forwarded-host"] ?? headers["host"]}`.split(",")[0].trim();
        server = new URL(`${page.protocol}//${host}`);
    } catch (e) {
        // e.g. the origin "null" of a sandboxed page
        return false;
    }

    // some proxies forward the host name without the port
    if (page.host === server.host || (server.port === "" && page.hostname === server.hostname)) {
        return true;
    }

    // The proxy replaced the public host name with the local address of this server, so there is nothing to compare with.
    return loopbackHostNames.includes(server.hostname) && proxyHeaders.some((name) => headers[name] !== undefined);
};

/**
 * Create the `verifyClient` option for a WebSocket server. Each rejected origin is logged once.
 *
 * @param hint what to do if the rejected page is a legitimate one
 */
export const createOriginVerifier = (serverName: string, isAllowed: (request: IncomingMessage) => boolean, hint: string = "") => {
    const rejectedOrigins = new Set<string>();
    return ({ req }: { req: IncomingMessage }): boolean => {
        if (isAllowed(req)) {
            return true;
        }
        const origin = `${req.headers["origin"]}`;
        if (!rejectedOrigins.has(origin) && rejectedOrigins.size < 100) {
            rejectedOrigins.add(origin);
            Log.error(`${serverName} rejected a connection from a web page of ${origin}. Host is ${req.headers["x-forwarded-host"] ?? req.headers["host"]}. ${hint}`);
        }
        return false;
    };
};
