import { IpcDispWinToMainProc } from "../../common/types/IpcEventArgType";
import { webFullAccessOption } from "../global/GlobalVariables";

/**
 * What a page in a web browser may ask for.
 *
 * TDM does not control the browser of a visitor, which can send any event with any contents. So every event passes
 * `getWebRefusal()` before it is handled. Each event of a display window has a rule here, a new event does not
 * compile without one:
 *
 *  - "harmless": it does not start a program and has no file name
 *  - "file": it has the name of a file or folder on the server. This name is not complete: it may depend on search
 *    paths, on the folder of the display or on an answer of the user. So it is checked where the file is opened,
 *    always with `isFileAllowed()` in fileAccess.ts
 *  - "never": it acts on the computer of the server or on the server itself. The pages do not send it in web mode
 *  - a function: it tells what is refused as long as the visitors do not have full access, `undefined` for nothing
 */
type type_webRule<T> = "harmless" | "file" | "never" | ((data: T) => string | undefined);

const webRules: { readonly [K in keyof IpcDispWinToMainProc]: type_webRule<IpcDispWinToMainProc[K]> } = {
    // ------------------------- programs ------------------------
    "execute-command": ({ command }) => `run the command "${command}"`,
    // each display with a script also stops it, this is no reason for a message
    "window-attached-script": ({ action, script }) => action === "run" ? `run the script ${script} of this display` : undefined,
    // it goes through folders and writes many files
    "file-converter-command": (data) => data["command"] === "start" ? "convert files" : undefined,
    // it writes any bytes, for example a program. A web page cannot record a video
    "save-video-file": ({ fileName }) => `save the video ${fileName}`,

    // --------------------------- files -------------------------
    "input-file-path": "file",
    "load-db-file-contents": "file",
    "open-tdl-file": "file",
    "reload-tdl-file": "file",
    "save-tdl-file": "file",
    "save-data-to-file": "file",
    // the TDL Viewer shows the script of the display
    "create-utility-display-window": "file",
    "fetch-folder-content": "file",
    "file-browser-command": "file",
    "fetch-thumbnail": "file",
    "terminal-command": "file",
    "save-text-file": "file",
    "open-text-file": "file",
    "get-media-content": "file",
    "read-embedded-display-tdl": "file",

    // ----------------------- the server itself -----------------
    "quit-tdm-process": "never",
    // these open a window or a menu on the screen of the server
    "open-webpage": "never",
    "show-context-menu": "never",
    "show-context-menu-sidebar": "never",
    // the answer when a window of the server is closed, it can save any text
    "window-will-be-closed-user-select": "never",
    // the log of the server is not for the visitors
    "register-log-viewer": "never",
    "unregister-log-viewer": "never",

    // -------------------------- others -------------------------
    // the file names in the gallery come from the profile
    "get-symbol-gallery": "harmless",
    // it only returns the name that the user types
    "select-a-file": "harmless",
    "websocket-ipc-connected-on-display-window": "harmless",
    "ping": "harmless",
    "new-tdl-rendered": "harmless",
    "set-window-title": "harmless",
    "duplicate-display": "harmless",
    "create-blank-display-window": "harmless",
    // there are no windows on the server, so nothing happens
    "bring-up-main-window": "harmless",
    "focus-window": "harmless",
    "close-window": "harmless",
    "zoom-window": "harmless",
    "move-window": "harmless",
    "take-screenshot": "harmless",
    "print-display-window": "harmless",
    // PVs
    "ca-get": "harmless",
    "pva-get": "harmless",
    "local-channel-get": "harmless",
    "global-channel-get": "harmless",
    "ca-get-meta": "harmless",
    "pva-get-meta": "harmless",
    "local-channel-get-meta": "harmless",
    "global-channel-get-meta": "harmless",
    "ca-put": "harmless",
    "pva-put": "harmless",
    "local-channel-put": "harmless",
    "global-channel-put": "harmless",
    "push-button-held": "harmless",
    "push-button-released": "harmless",
    "ca-monitor": "harmless",
    "pva-monitor": "harmless",
    "local-channel-monitor": "harmless",
    "global-channel-monitor": "harmless",
    "destroy-ca-channel": "harmless",
    "destroy-pva-channel": "harmless",
    "destroy-local-channel": "harmless",
    "destroy-global-channel": "harmless",
    "request-archive-data": "harmless",
    // tools
    "processes-info": "harmless",
    "epics-stats": "harmless",
    "ca-snooper-command": "harmless",
    "ca-sw-command": "harmless",
    "request-epics-dbd": "harmless",
};

/**
 * Whether the server refuses this event of a web page.
 *
 * @param data already verified
 * @param hasFullAccess the server was started with `--web-full-access`
 *
 * @returns `undefined` if the event can be handled. Otherwise the lines of the message for the user. There are none for
 *          an event that no page of TDM sends.
 */
export const getWebRefusal = <T extends keyof IpcDispWinToMainProc>(eventName: T, data: IpcDispWinToMainProc[T], hasFullAccess: boolean): string[] | undefined => {
    const rule: type_webRule<IpcDispWinToMainProc[T]> = webRules[eventName];
    if (rule === "never") {
        return [];
    }
    const refusedAction = typeof rule === "function" && !hasFullAccess ? rule(data) : undefined;
    return refusedAction === undefined ? undefined : [
        `You are not allowed to ${refusedAction} on this web server.`,
        `The administrator of the server can allow it with the command line option ${webFullAccessOption}.`,
    ];
};
