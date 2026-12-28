import * as http from "http";
import * as https from "https";

const MAX_REDIRECTS = 10;

const get = async (url: URL, signal: AbortSignal): Promise<http.IncomingMessage> => {
    const options: https.RequestOptions = {
        signal,
        headers: { "accept": "*/*", "user-agent": "node" },
        // Display servers inside a facility often have a self-signed certificate.
        // It is accepted for this request only, never for the whole process.
        rejectUnauthorized: false,
    };
    return new Promise((resolve, reject) => {
        let isAnswered = false;
        const onResponse = (response: http.IncomingMessage) => {
            isAnswered = true;
            resolve(response);
        };
        const request = url.protocol === "https:" ? https.get(url, options, onResponse) : http.get(url, options, onResponse);
        request.on("error", (e: NodeJS.ErrnoException) => {
            if (request.reusedSocket && !isAnswered && e.code === "ECONNRESET") {
                // the server closed the idle connection just when it was used again
                get(url, signal).then(resolve, reject);
            } else {
                reject(e);
            }
        });
    });
};

const readBody = async (startUrl: string, signal: AbortSignal): Promise<string> => {
    let url = new URL(startUrl);
    for (let ii = 0; ii <= MAX_REDIRECTS; ii++) {
        const response = await get(url, signal);
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400 && response.headers.location !== undefined) {
            // nobody reads the rest, which may never end
            response.destroy();
            url = new URL(response.headers.location, url);
            continue;
        }
        // 206 is only a part of the file, although nobody has asked for a part
        if (status < 200 || status >= 300 || status === 206) {
            response.destroy();
            throw new Error(`HTTP ${status} ${response.statusMessage}`);
        }
        const chunks: Buffer[] = [];
        for await (const chunk of response) {
            chunks.push(chunk);
        }
        // the decoder also removes a byte order mark
        return new TextDecoder().decode(Buffer.concat(chunks));
    }
    throw new Error("too many redirects");
};

/**
 * Read a display file from a http:// or https:// address.
 *
 * @param timeoutMs time limit for the complete file.
 * @throws when the server does not send the complete file in time, or answers with an error.
 */
export const readRemoteText = async (url: string, timeoutMs: number = 30000): Promise<string> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await readBody(url, controller.signal);
    } catch (e) {
        const reason = controller.signal.aborted ? `no complete answer within ${timeoutMs / 1000} s` : e instanceof Error ? e.message : e;
        throw new Error(`Cannot read ${url}: ${reason}`);
    } finally {
        clearTimeout(timer);
    }
};
