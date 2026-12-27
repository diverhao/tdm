import { randomUUID } from "crypto";
import { app } from "electron";
import express, { NextFunction, Request, Response } from "express";
import http from "http";
import session from "express-session";
import { Log } from "../../common/Log";
import path from "path";
import { MainProcess } from "../mainProcess/MainProcess";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import { FileReader } from "../file/FileReader";
import { type_options_createDisplayWindow } from "../windows/WindowAgentsManager";
import { type_tdl } from "../../common/GlobalVariables";
import { createWebFilesHandlers } from "./webFiles";

/**
 * Write a string as a value in an inline script. A "<" could close the script element.
 */
const toInlineScriptValue = (value: string): string => {
    return JSON.stringify(value).replaceAll("<", "\\u003c");
};

export class WebServer {
    private _mainProcess: MainProcess;
    private _port: number;
    private _basePath: string;
    private _httpServer: http.Server | undefined;
    // each page gets it and shows it when it connects, see isOwnPage()
    private readonly _pageToken = randomUUID();

    constructor(mainProcess: MainProcess, port: number, basePath: string) {
        this._port = port;
        this._mainProcess = mainProcess;
        this._basePath = this.normalizeBasePath(basePath);
        this.createServer();
    }

    // ------------------------- server --------------------------

    createServer = () => {
        const server = express();
        const httpServer = http.createServer(server);

        // ----------------------- middleware stack ----------------------------
        // all incoming http requests go through the middleware

        // a session is stored only after somebody writes to it, see authMiddleware
        server.use(session({
            secret: randomUUID(),
            resave: false,
            saveUninitialized: false
        }));

        // ----------------------- GET --------------------------------

        // user visit the base page
        server.get(this.getBaseRoute(), async (request: Request, response: Response) => {
            Log.info("New http connection coming in from", request.socket.address());
            // read first tdl file
            const tdlResult = await this.readFirstTdl();
            if (tdlResult === undefined) {
                response.status(500).type("text").send("The default display of this TDM server cannot be read.");
                return;
            }
            if (request.method === "HEAD") {
                // only a check of the server, there will be no page
                response.type("html").end();
                return;
            }
            const displayWindowAgent = this.createFirstDisplayWindowAgent(tdlResult);
            if (displayWindowAgent === undefined) {
                response.status(500).type("text").send("The default display of this TDM server cannot be opened.");
                return;
            }

            response.type("html").send(this.generateDisplayWindowHtml({
                basePath: this.getBasePath(),
                displayWindowId: displayWindowAgent.getId(),
            }));

            // after the ipc is connected
            displayWindowAgent.getDisplayWindowLifeCycleManager().createBrowserWindow({}, true).catch((e) => {
                Log.error("Failed to open display", displayWindowAgent.getId(), "in the web page", e);
            });
        });


        // when we open a new tab from ActionButton for FileBrowser, it first sends command to let main process prepare 
        // the resources, i.e. read TDL file, create DisplayWindowAgent, etc, then main process notify
        // the client that "I'm ready to go", the client initiate such a GET request by `window.open(DisplayWindow.html,...)`
        server.get(this.toRoute("/DisplayWindow.html"), (request: Request, response: Response) => {
            const { displayWindowId, nav } = request.query;
            // see WindowAgentsManager.obtainDisplayWindowId()
            if (typeof displayWindowId !== "string" || !/^\d+-\d+$/.test(displayWindowId)) {
                Log.error("Cannot extract displayWindowId from GET");
                response.status(400).type("text").send("The address of this TDM display is not valid.");
                return;
            }

            if (this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId) === undefined) {
                // the display is already released, or the server was restarted: start again with the default display
                response.redirect("./");
                return;
            }

            if (nav === "new") {
                response.type("html").send(this.generateDisplayWindowHtml({
                    basePath: this.getBasePath(),
                    displayWindowId: displayWindowId,
                }));
            } else {
                // no nav param means it's a refresh
                response.type("html").send(`
                    <html>
                        <h1 style="color:rgba(255, 115, 0, 0.68)">
                            Do not refresh or forward/back TDM web page, use "Reload Display" in right click button.
                        </h1>
                        <img src="${this.withBasePath("/webpack")}/resources/webpages/context-menu-web-mode-reload-display.png" style="width:auto"></img>
                    </html>
                    `);
            }
        })

        server.get(this.toRoute("/HelpWindow.html"), (request: Request, response: Response) => {
            response.sendFile(path.join(__dirname, "../../webpack/HelpWindow.html"));
        })

        // todo: test
        server.set("trust proxy", true);

        const authMiddleware = (req: any, res: Response, next: NextFunction) => {
            const remoteAddr = req.socket.remoteAddress;
            if (remoteAddr !== "127.0.0.1" && remoteAddr !== "::1") {
                res.status(403).send("Forbidden");
                return;
            }

            const user = req.header("x-forwarded-user");
            if (!user) {
                res.status(401).send("Unauthorized");
                return;
            }

            req.session.user = {
                name: user,
                email: req.header("x-forwarded-email") ?? "",
                groups: (req.header("x-forwarded-groups") ?? "").split(",").map((s: string) => s.trim()).filter(Boolean),
            };

            next();
        };

        // server.use(authMiddleware);

        // order matters, put them at last
        const webFilesHandlers = createWebFilesHandlers(path.join(__dirname, "../../webpack"));
        server.use(this.getBaseRoute(), webFilesHandlers);
        server.use(this.toRoute("/webpack"), webFilesHandlers);

        httpServer.on("error", (err: Error) => {
            if (httpServer.listening) {
                // e.g. one connection could not be accepted, the pages that are open must go on
                Log.error("HTTP server error:", err);
                return;
            }
            Log.fatal(`HTTP server on port ${this.getPort()} failed, quit TDM.`, err);
            app.exit(1);
        });
        httpServer.listen(this.getPort(), "127.0.0.1");

        this._httpServer = httpServer;
    };

    // ------------------------ base path ------------------------

    /**
     * The path as browsers send it, for example with %20 instead of a space
     */
    private normalizeBasePath(basePath: string): string {
        if (basePath === "" || basePath === "/") {
            return "";
        }
        const withLeadingSlash = basePath.startsWith("/") ? basePath : `/${basePath}`;
        const { pathname } = new URL(`http://localhost${withLeadingSlash}`);
        return pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
    }

    private getBaseRoute(): string {
        return this._basePath === "" ? "/" : this.toRoute("");
    }

    /**
     * The base path and a suffix for Express, where some characters of a path have a special meaning
     */
    private toRoute(suffix: string): string {
        return this.withBasePath(suffix).replace(/[{}()[\]+?!:*\\]/g, "\\$&");
    }

    withBasePath(suffix: string): string {
        return this._basePath === "" ? suffix : `${this._basePath}${suffix}`;
    }

    // ---------------------- first display ----------------------

    readFirstTdl = async (): Promise<{ tdl: type_tdl; fullTdlFileName: string; } | undefined> => {
        const mainProcess = this.getMainProcess();
        const profiles = mainProcess.getProfiles();
        const selectedProfile = profiles.getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("No profile is selected");
            return undefined;
        }

        // the profile may have an element that is not a string
        const tdlFileName: unknown = selectedProfile.getDefaultTdlFiles()[0];
        if (typeof tdlFileName !== "string") {
            Log.error("No default TDL files");
            return undefined;
        }

        try {
            return await FileReader.readTdlFile(tdlFileName, selectedProfile, undefined, false, [], mainProcess.getProfileMacros());
        } catch (e) {
            Log.error("Cannot read default TDL file", tdlFileName, e);
            return undefined;
        }
    }

    createFirstDisplayWindowAgent = (tdlResult: { tdl: type_tdl; fullTdlFileName: string; }): DisplayWindowAgent | undefined => {
        const mainProcess = this.getMainProcess();
        const windowAgentsManager = mainProcess.getWindowAgentsManager();
        const profiles = mainProcess.getProfiles();
        const selectedProfile = profiles.getSelectedProfile();
        if (selectedProfile === undefined) {
            return undefined;
        }
        const macros = mainProcess.getProfileMacros();
        const mode = selectedProfile.getMode() as "editing" | "operating";
        const editable = selectedProfile.getEditable();

        const tdl = tdlResult["tdl"];
        const fullTdlFileName = tdlResult["fullTdlFileName"];
        const options: type_options_createDisplayWindow = {
            tdl: tdl,
            mode: mode,
            editable: editable,
            tdlFileName: fullTdlFileName,
            macros: macros,
            hide: false,
        };
        const displayWindowId = windowAgentsManager.obtainDisplayWindowId();
        return windowAgentsManager.createDisplayWindowAgent(options, displayWindowId);
    }

    // --------------------------- page --------------------------

    generateDisplayWindowHtml = (option: { basePath: string, displayWindowId: string }) => {

        const { basePath, displayWindowId } = option;

        return (
            `
<!DOCTYPE html>

<html>
	<head>
	</head>

	<body style="-webkit-print-color-adjust: exact; width: 100%; height: 100%;">
		<div id="root"></div>
		<!-- one solution for Electron's "exports is not defined" error -->
		<!-- We must also change "nodeIntegration" and "contextIsolation" in "app.js" -->
		<!-- https://stackoverflow.com/questions/54619111/typescript-electron-exports-is-not-defined -->
		<!-- another solution for Electron's "exports is not defined" error -->
		<!-- manually define a global variable "exports" -->
		<script>
			var exports = {};
            window.basePath = ${toInlineScriptValue(basePath)};
            window.pageToken = ${toInlineScriptValue(this._pageToken)};
		</script>

		<!-- load from webpack package  -->
		<!-- the webpack package is transpiled to ESM module type (import/export), it can be loade by both -->
		<!-- electron.js and browser. The embedded display (iframe) can be correctly displayed in this way. -->
		<!-- it takes a significant amount of time to bundle the stuff -->
		<!-- one significant difference between bundled and un-bundled versions is the __dirname is always / in bundled -->
		<!-- version. In un-bundled version, the __dirname is the .js file's path on hard drive -->
		<!-- The relative path for img (e.g. "../../abc.svg") is w.r.t. this html file. The "file://" prefix should always -->
		<!-- come with absolute path -->
		<!-- it is recommended to use for production -->
		<script type="module" src="${basePath}/webpack/DisplayWindowClient.js"></script>

		<script type="module">
			const urlParams = new URLSearchParams(window.location.search);
			const ipcServerPort = urlParams.get("ipcServerPort");
            const displayWindowId = ${toInlineScriptValue(displayWindowId)};
			const hostnameRaw = urlParams.get("hostname"); // might be null
			const hostname = hostnameRaw === null ? undefined : hostnameRaw;

          	new window.DisplayWindowClientClass(displayWindowId, parseInt(ipcServerPort), hostname);

		</script>
	</body>
</html>
`
        )
    }

    /**
     * Whether a WebSocket request comes from a page of this server. A page from another web site cannot read our pages,
     * so it does not know the token. This also works behind a reverse proxy that does not tell the public host name.
     *
     * @param requestUrl path and query of the request
     */
    isOwnPage = (requestUrl: string | undefined): boolean => {
        return new URLSearchParams(requestUrl?.split("?")[1]).get("token") === this._pageToken;
    }

    // --------------------- getters and setters ---------------------

    getMainProcess = () => {
        return this._mainProcess;
    };

    getPort = () => {
        return this._port;
    };

    getBasePath = () => {
        return this._basePath;
    }

    getHttpServer = () => {
        return this._httpServer;
    }
}
