/**
 * This file can be imported by both main and renderer process.
 */

import {
    ChannelBatch, ChannelProtocol, channelKey, isIaValue, normalizeChannelName,
    type_dbrData, type_IaValue, type_pva_value, verifyDbrData,
} from "../Epics";
import type { type_tdl } from "../GlobalVariables";
import { utilityWindowTypes } from "./type_utilityWindow";
import {
    hasOwnIpcEvent, InferIpcEventMap, ipcArray, ipcBoolean, ipcCustom, ipcLiteral, ipcNumber, ipcObject, ipcOptional,
    ipcRecord, ipcString, ipcTuple, ipcUnion, ipcUnknown, type_IpcValueSchema, verifyIpcEvent,
} from "./ipcSchema";
import type { type_macros_tdl } from "./type_widget_tdl";

/**
 * Input argument types for command line.
 * 
 * It is the return type of `ArgParser.parseArgs()`.
 * 
 * For "--attach" option, nominally it is port number of opener websocket, > 0
 * 
 */
export type type_input_args = {
    macros: type_macros_tdl;
    settings: string;
    profile: string;
    alsoOpenDefaults: boolean;
    fileNames: string[];
    // internal use only:
    // -1 means open in a new TDM instance
    // -2 means we are trying to open a tdl file from file manager
    attach: number;
    flexibleAttach: boolean;
    cwd: string;
    mainProcessMode: "desktop" | "web";
    httpServerPort: number;
    httpServerBasePath: string;
    // web mode: the visitors can run commands and use all files, see src/mainProcess/mainProcess/webRequests.ts
    webFullAccess?: boolean;
    site: string;
};

export type type_about_info = {
    "Authors": string[],
    "Organizations": string[],
    "Electron": string[],
    "Version": string[],
    "Operating System": string[],
    "License": string[],
    "Chromium": string[],
    "Node.js": string[],
    "V8": string[],
    "Build Date": string[],
}

export type type_folder_content = type_single_file_folder[];


export type type_single_file_folder = {
    name: string, // only the name for regular file/folder, absolute path for bookmark
    type: "file" | "folder",
    size: number,
    timeModified: number,
};

export type type_logData = {
    timeMsSinceEpoch: number,
    profileName: string,
    type: "fatal" | "error" | "warn" | "info" | "debug" | "trace",
    args: any[],
}

export type type_DialogMessageBoxButton = { text: string, handleClick?: undefined | ((dialogInputText?: string) => void) };
type type_DialogInputBoxButton = type_DialogMessageBoxButton;

export type type_DialogMessageBox = {
    command?: string,
    messageType: "error" | "warning" | "info", // symbol
    humanReadableMessages: string[], // each string has a new line
    rawMessages: string[], // computer generated messages
    buttons?: type_DialogMessageBoxButton[],
    attachment?: any,
};

export type type_DialogInputBox = {
    command: string,
    humanReadableMessages: string[], // each string has a new line
    buttons?: type_DialogInputBoxButton[],
    defaultInputText: string,
    attachment?: any,
    questionId?: number, // comes back with the answer to the main process
};


// ================= Renderer-to-main IPC schema registries =================

const ipcAnyRecord = (): type_IpcValueSchema<Record<string, any>> => ipcRecord(ipcUnknown<any>("JSON-compatible value"));
const ipcAnyArray = (): type_IpcValueSchema<any[]> => ipcArray(ipcUnknown<any>("JSON-compatible value"));

const ipcMacrosSchema: type_IpcValueSchema<type_macros_tdl> = ipcArray(
    ipcTuple([ipcString(), ipcString()])
);

// The whole display is not checked here, only that it is an object. Each widget is checked when it is created, so that
// one bad widget becomes an error box and does not stop the display.
const ipcTdlSchema = ipcRecord(ipcUnknown("widget TDL")) as type_IpcValueSchema<type_tdl>;

const ipcUtilityTypeSchema = ipcLiteral(...utilityWindowTypes);

/** latin1 maps every byte to one character, so a text that is not valid UTF-8 can be saved without changing its other bytes */
const ipcTextEncodingSchema = ipcLiteral("utf-8", "latin1");

const ipcInputArgsSchema: type_IpcValueSchema<type_input_args> = ipcObject({
    macros: ipcMacrosSchema,
    settings: ipcString(),
    profile: ipcString(),
    alsoOpenDefaults: ipcBoolean(),
    fileNames: ipcArray(ipcString()),
    attach: ipcNumber(),
    flexibleAttach: ipcBoolean(),
    cwd: ipcString(),
    mainProcessMode: ipcLiteral("desktop", "web"),
    httpServerPort: ipcNumber(),
    httpServerBasePath: ipcString(),
    webFullAccess: ipcOptional(ipcBoolean()),
    site: ipcString(),
});

const ipcInputFilePathSchema = ipcObject({
    windowId: ipcString(),
    fileName: ipcString(),
    questionId: ipcOptional(ipcNumber()),
});

const ipcQuitTdmProcessSchema = ipcObject({
    confirmToQuit: ipcBoolean(),
});

const ipcFocusWindowSchema = ipcObject({
    displayWindowId: ipcString(),
});

const ipcCloseWindowSchema = ipcObject({
    displayWindowId: ipcString(),
});

const ipcCreateBlankDisplayWindowSchema = ipcObject({
    windowId: ipcString(),
});

const ipcOpenTdlFileSchema = ipcObject({
    tdl: ipcOptional(ipcTdlSchema),
    tdlFileNames: ipcOptional(ipcArray(ipcString())),
    mode: ipcLiteral("editing", "operating"),
    editable: ipcBoolean(),
    macros: ipcMacrosSchema,
    currentTdlFolder: ipcOptional(ipcString()),
    windowId: ipcString(),
    sendContentsToWindow: ipcOptional(ipcBoolean()),
    // show the display in the window that asks for it, not in a new one
    inSameWindow: ipcOptional(ipcBoolean()),
    // the user has chosen the file, it is not a link of the display (in the window of a tool this is known without it)
    openedByHand: ipcOptional(ipcBoolean()),
});

const ipcCreateUtilityDisplayWindowSchema = ipcObject({
    utilityType: ipcUtilityTypeSchema,
    utilityOptions: ipcAnyRecord(),
    windowId: ipcString(),
});

const ipcOpenWebpageSchema = ipcObject({
    url: ipcString(),
});

// Requests carry the bare PV name, including a PVA field path if present.
// The event determines the protocol, and the envelope determines the window.
// Replies and monitor batches use protocol-prefixed keys, without a window suffix.
const ipcBareName = (expected: string, protocol: ChannelProtocol) => ipcCustom<string>(expected, value =>
    typeof value === "string" && channelKey(protocol, value) !== undefined);
const ipcCaName = ipcBareName("bare CA name", ChannelProtocol.CA);
const ipcPvaName = ipcBareName("bare PVA name and optional field path", ChannelProtocol.PVA);
// local and global channels share the name rules
const ipcIaName = ipcBareName("bare internal channel name", ChannelProtocol.LOC);
const isChannelKey = (value: unknown) => typeof value === "string" && normalizeChannelName(value) === value;
const ipcKey = ipcCustom<string>("normalized channel key", isChannelKey);
const ipcIoId = ipcCustom<number>("non-negative integer I/O ID", value =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
const ipcNumberOrNaN = ipcCustom<number>("number", value => typeof value === "number");
const ipcTimeout = ipcCustom<number>("non-negative timeout", value =>
    typeof value === "number" && Number.isFinite(value) && value >= 0);
const ipcCaChannel = ipcObject({ channelName: ipcCaName });
const ipcPvaChannel = ipcObject({ channelName: ipcPvaName });
const ipcIaChannel = ipcObject({ channelName: ipcIaName });
const caRequest = { channelName: ipcCaName, ioId: ipcOptional(ipcIoId) };
const pvaRequest = { channelName: ipcPvaName, ioId: ipcOptional(ipcIoId) };
// Only this bit of the PV changes, the other bits stay as they are. For the size see setBit().
const ipcBitChange = { bit: ipcOptional(ipcNumber()), signedSize: ipcOptional(ipcNumber()) };
const iaRequest = { channelName: ipcIaName, ioId: ipcOptional(ipcIoId) };
const channelReply = { channelName: ipcKey, ioId: ipcOptional(ipcIoId) };
const ipcPvaInput = ipcCustom<type_pva_value>("PVA scalar or array", value =>
    isIaValue(value) || typeof value === "boolean" || (Array.isArray(value) && !value.includes(undefined) && value.every(item => typeof item === "boolean")));
const ipcPvaValueRequest = ipcLiteral("", "value", "value.index", "index");
// PVA monitors can deliver partial structures or arrays of structures.
// Validate the batch envelope once and let each renderer channel decode its samples.
const ipcBatch = ipcCustom<ChannelBatch>("channel keys with arrays of samples", value =>
    typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.entries(value).every(([key, samples]) => isChannelKey(key) && Array.isArray(samples)));
const ipcIaValue = ipcCustom<type_IaValue>("number, string or homogeneous array", isIaValue);
const ipcIaMetadata = ipcObject({
    ...iaRequest,
    initialValue: ipcOptional(ipcIaValue),
    enumChoices: ipcOptional(ipcArray(ipcString())),
});
const ipcIaPut = ipcObject({ ...iaRequest, value: ipcIaValue, process: ipcOptional(ipcBoolean()) });
const ipcIaResult = ipcObject({
    ...channelReply,
    value: ipcIaValue,
    isEmptyTextArray: ipcOptional(ipcBoolean()),
    enumChoices: ipcArray(ipcString()),
    secondsSinceEpoch: ipcNumber(),
    nanoSeconds: ipcNumber(),
});
const ipcDbr = ipcCustom<type_dbrData>("DBR data", verifyDbrData);
// an IOC may send NaN or Infinity, but a client writes only finite numbers
const ipcDbrInput = ipcCustom<type_dbrData>("DBR data without NaN or Infinity", value => verifyDbrData(value) && isIaValue(value.value));

const IpcDispWinToMainProcSchema = {
    "input-file-path": ipcInputFilePathSchema,
    "get-symbol-gallery": ipcObject({
        page: ipcNumber(),
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        update: ipcOptional(ipcBoolean()),
    }),
    "load-db-file-contents": ipcObject({
        dbFileName: ipcOptional(ipcString()),
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
    }),
    "quit-tdm-process": ipcQuitTdmProcessSchema,
    "websocket-ipc-connected-on-display-window": ipcObject({
        processId: ipcString(),
        windowId: ipcString(),
        reconnect: ipcBoolean(),
    }),
    "bring-up-main-window": ipcObject({}),
    "focus-window": ipcFocusWindowSchema,
    "close-window": ipcCloseWindowSchema,
    "set-window-title": ipcObject({
        windowId: ipcString(),
        newTitle: ipcString(),
        modified: ipcOptional(ipcLiteral(" [Modified]", "")),
    }),
    "window-will-be-closed-user-select": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        select: ipcLiteral("save", "don't save", "cancel"),
        fileName: ipcString(),
        fileContent: ipcString(),
        dataType: ipcLiteral("tdl", "db", "data-viewer", "text", "media", "script", "file-converter", "picture"),
        // see "ask-before-overwriting"
        overwrite: ipcOptional(ipcBoolean()),
        // The user is asked for a file name and can go on editing. The page gets "tdl-file-saved" with this number, or
        // the messages for a text file, and then "window-will-be-closed" again.
        saveId: ipcOptional(ipcNumber()),
        // of a text file, as in "text-file-contents"
        encoding: ipcOptional(ipcTextEncodingSchema),
    }),
    "duplicate-display": ipcObject({
        options: ipcObject({
            tdl: ipcTdlSchema,
            mode: ipcLiteral("operating", "editing"),
            externalMacros: ipcMacrosSchema,
            windowId: ipcString(),
        }),
    }),
    "create-blank-display-window": ipcCreateBlankDisplayWindowSchema,
    "zoom-window": ipcObject({
        displayWindowId: ipcString(),
        zoomDirection: ipcLiteral("in", "out"),
    }),
    "move-window": ipcObject({
        displayWindowId: ipcString(),
        dx: ipcNumber(),
        dy: ipcNumber(),
    }),
    "open-tdl-file": ipcOpenTdlFileSchema,
    "reload-tdl-file": ipcObject({
        displayWindowId: ipcString(),
        tdlFileName: ipcString(),
        mode: ipcLiteral("editing", "operating"),
        editable: ipcBoolean(),
        externalMacros: ipcMacrosSchema,
    }),
    "save-tdl-file": ipcObject({
        windowId: ipcString(),
        tdl: ipcTdlSchema,
        tdlFileName1: ipcString(),
        // comes back in "tdl-file-saved", "tdl-file-not-saved" or "ask-before-overwriting"
        saveId: ipcNumber(),
        // the user has answered that question
        overwrite: ipcOptional(ipcBoolean()),
        // the "new-tdl" that has brought this display
        updateId: ipcOptional(ipcNumber()),
    }),
    "save-data-to-file": ipcObject({
        displayWindowId: ipcString(),
        data: ipcUnknown<any>("JSON-compatible value"),
        preferredFileTypes: ipcArray(ipcString()),
        fileName: ipcString(),
    }),
    "new-tdl-rendered": ipcObject({
        displayWindowId: ipcString(),
        windowName: ipcString(),
        tdlFileName: ipcString(),
        mode: ipcString(),
        // the number of the "new-tdl" message that was rendered
        updateId: ipcOptional(ipcNumber()),
    }),
    "window-attached-script": ipcObject({
        displayWindowId: ipcString(),
        action: ipcLiteral("run", "terminate"),
        script: ipcString(),
    }),
    "ca-get": ipcObject({ ...caRequest, ioTimeout: ipcTimeout }),
    "pva-get": ipcObject({ ...pvaRequest, ioTimeout: ipcTimeout }),
    "local-channel-get": ipcObject(iaRequest),
    "global-channel-get": ipcObject(iaRequest),
    "ca-get-meta": ipcObject({ ...caRequest, ioTimeout: ipcOptional(ipcTimeout) }),
    "pva-get-meta": ipcObject({ ...pvaRequest, ioTimeout: ipcOptional(ipcTimeout) }),
    "local-channel-get-meta": ipcIaMetadata,
    "global-channel-get-meta": ipcIaMetadata,
    // stateName: the name that the page has for the written state of an enum PV
    "ca-put": ipcObject({ ...caRequest, dbrData: ipcDbrInput, stateName: ipcOptional(ipcString()), ...ipcBitChange }),
    "pva-put": ipcObject({
        ...pvaRequest,
        value: ipcPvaInput,
        valuePvRequest: ipcPvaValueRequest,
        stateName: ipcOptional(ipcString()),
        ...ipcBitChange,
    }),
    "local-channel-put": ipcIaPut,
    "global-channel-put": ipcIaPut,
    // A push button is held down. If the page goes away before it is released, the main process writes its release value.
    "push-button-held": ipcObject({
        widgetKey: ipcString(),
        channelName: ipcKey,
        value: ipcPvaInput,
        valuePvRequest: ipcOptional(ipcPvaValueRequest),
        stateName: ipcOptional(ipcString()),
        ...ipcBitChange,
    }),
    // the page has written the release value itself
    "push-button-released": ipcObject({ widgetKey: ipcString() }),
    "ca-monitor": ipcCaChannel,
    "pva-monitor": ipcPvaChannel,
    "local-channel-monitor": ipcIaChannel,
    "global-channel-monitor": ipcIaChannel,
    "destroy-ca-channel": ipcCaChannel,
    "destroy-pva-channel": ipcPvaChannel,
    "destroy-local-channel": ipcIaChannel,
    "destroy-global-channel": ipcIaChannel,
    "show-context-menu": ipcObject({
        mode: ipcString(),
        displayWindowId: ipcString(),
        widgetKeys: ipcArray(ipcString()),
        options: ipcOptional(ipcAnyRecord()),
    }),
    "show-context-menu-sidebar": ipcObject({
        mode: ipcString(),
        displayWindowId: ipcString(),
        widgetKeys: ipcArray(ipcString()),
        options: ipcOptional(ipcAnyRecord()),
    }),
    "create-utility-display-window": ipcCreateUtilityDisplayWindowSchema,
    "processes-info": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        withThumbnail: ipcBoolean(),
    }),
    "epics-stats": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
    }),
    "ca-snooper-command": ipcObject({
        command: ipcLiteral("start", "stop"),
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
    }),
    "request-epics-dbd": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
    }),
    "ca-sw-command": ipcObject({
        command: ipcLiteral("start", "stop"),
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
    }),
    "fetch-folder-content": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        folderPath: ipcString(),
        // only the type of a bookmark in this folder is wanted, so the user gets no message if the folder cannot be read
        isForBookmark: ipcOptional(ipcBoolean()),
    }),
    "file-browser-command": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        command: ipcLiteral("change-item-name", "create-tdl-file", "create-folder"),
        folder: ipcOptional(ipcString()),
        oldName: ipcOptional(ipcString()),
        newName: ipcOptional(ipcString()),
        fullFileName: ipcOptional(ipcString()),
        fullFolderName: ipcOptional(ipcString()),
    }),
    "fetch-thumbnail": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        tdlFileName: ipcString(),
    }),
    "select-a-file": ipcObject({
        options: ipcAnyRecord(),
        fileName1: ipcOptional(ipcString()),
    }),
    "open-webpage": ipcOpenWebpageSchema,
    "execute-command": ipcObject({
        displayWindowId: ipcString(),
        command: ipcString(),
    }),
    "terminal-command": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        ioId: ipcNumber(),
        command: ipcLiteral("os.homedir", "os.userInfo", "fs.readdir", "fs.stat", "fs.isDirectory"),
        args: ipcAnyArray(),
    }),
    "take-screenshot": ipcObject({
        displayWindowId: ipcString(),
        destination: ipcLiteral("file", "clipboard", "folder"),
    }),
    "print-display-window": ipcObject({
        displayWindowId: ipcString(),
    }),
    "request-archive-data": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        channelName: ipcString(),
        startTime: ipcNumber(),
        endTime: ipcNumber(),
    }),
    "register-log-viewer": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
    }),
    "unregister-log-viewer": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
    }),
    "file-converter-command": ipcUnion(
        ipcObject({
            command: ipcLiteral("start"),
            src: ipcString(),
            dest: ipcString(),
            depth: ipcNumber(),
            displayWindowId: ipcString(),
            widgetKey: ipcString(),
        }),
        ipcObject({
            command: ipcLiteral("stop"),
            displayWindowId: ipcString(),
            widgetKey: ipcString(),
        })
    ),
    // a long recording is sent in several parts, one after the other
    "save-video-file": ipcObject({
        displayWindowId: ipcString(),
        fileName: ipcString(),
        fileContents: ipcString(),
        isFirstPart: ipcBoolean(),
        isLastPart: ipcBoolean(),
        // where this part starts in the file [byte]
        position: ipcOptional(ipcNumber()),
    }),
    "save-text-file": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        fileName: ipcString(),
        fileContents: ipcString(),
        // as in "text-file-contents"
        encoding: ipcOptional(ipcTextEncodingSchema),
        // comes back in "update-text-editor-modified-status"
        saveId: ipcOptional(ipcNumber()),
        // see "ask-before-overwriting"
        overwrite: ipcOptional(ipcBoolean()),
    }),
    "get-media-content": ipcObject({
        fullFileName: ipcString(),
        widgetKey: ipcString(),
        displayWindowId: ipcString(),
    }),
    "ping": ipcObject({
        displayWindowId: ipcString(),
        id: ipcString(),
        time: ipcNumber(),
    }),
    "read-embedded-display-tdl": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        // returned unchanged in the reply, so that the widget can tell an outdated reply
        requestNumber: ipcNumber(),
        tdlFileName: ipcString(),
        currentTdlFolder: ipcString(),
        macros: ipcMacrosSchema,
    }),
    "open-text-file": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        fileName: ipcString(),
        fileContent: ipcString(),
        manualOpen: ipcBoolean(),
        openNewWindow: ipcBoolean(),
    }),
} as const satisfies Readonly<Record<string, type_IpcValueSchema<any>>>;

const IpcMainWinToMainProcSchema = {
    "new-tdm-process": ipcObject({}),
    "input-file-path": ipcInputFilePathSchema,
    "quit-tdm-process": ipcQuitTdmProcessSchema,
    "websocket-ipc-connected-on-main-window": ipcObject({
        processId: ipcString(),
        windowId: ipcString(),
        reconnect: ipcBoolean(),
        // whether the page has got the profiles over an earlier connection
        hasProfiles: ipcOptional(ipcBoolean()),
        // the file that these profiles came from
        profilesFileName: ipcOptional(ipcString()),
    }),
    "profile-selected": ipcObject({
        selectedProfileName: ipcString(),
        // the file that the profiles on the page came from
        profilesFileName: ipcOptional(ipcString()),
        args: ipcOptional(ipcInputArgsSchema),
        openDefaultDisplayWindows: ipcOptional(ipcBoolean()),
    }),
    "focus-window": ipcFocusWindowSchema,
    "close-window": ipcCloseWindowSchema,
    "open-default-display-windows": ipcObject({
        windowId: ipcString(),
    }),
    "create-blank-display-window": ipcCreateBlankDisplayWindowSchema,
    "open-tdl-file": ipcOpenTdlFileSchema,
    "main-window-show-context-menu": ipcObject({
        menu: ipcArray(ipcLiteral("copy", "cut", "paste")),
    }),
    "create-utility-display-window": ipcCreateUtilityDisplayWindowSchema,
    "open-profiles": ipcObject({
        profilesFileName1: ipcOptional(ipcString()),
    }),
    "save-profiles": ipcObject({
        modifiedProfiles: ipcAnyRecord(),
        filePath1: ipcOptional(ipcString()),
        // comes back in "log-file-name"
        saveId: ipcOptional(ipcNumber()),
    }),
    "save-profiles-as": ipcObject({
        modifiedProfiles: ipcAnyRecord(),
        filePath1: ipcOptional(ipcString()),
    }),
    "main-window-will-be-closed-user-select": ipcObject({
        select: ipcLiteral("save", "don't save", "cancel"),
        // only for "save", as in "save-profiles"
        modifiedProfiles: ipcOptional(ipcAnyRecord()),
        filePath1: ipcOptional(ipcString()),
        saveId: ipcOptional(ipcNumber()),
    }),
    "open-webpage": ipcOpenWebpageSchema,
} as const satisfies Readonly<Record<string, type_IpcValueSchema<any>>>;

// ================= Main-to-renderer IPC schema registries =================

const ipcAboutInfoSchema: type_IpcValueSchema<type_about_info> = ipcObject({
    Authors: ipcArray(ipcString()),
    Organizations: ipcArray(ipcString()),
    Electron: ipcArray(ipcString()),
    Version: ipcArray(ipcString()),
    "Operating System": ipcArray(ipcString()),
    License: ipcArray(ipcString()),
    Chromium: ipcArray(ipcString()),
    "Node.js": ipcArray(ipcString()),
    V8: ipcArray(ipcString()),
    "Build Date": ipcArray(ipcString()),
});

const ipcDialogMessageBoxButtonSchema: type_IpcValueSchema<type_DialogMessageBoxButton> = ipcObject({
    text: ipcString(),
    handleClick: ipcOptional(ipcCustom<(dialogInputText?: string) => void>(
        "function",
        (value) => typeof value === "function",
    )),
});

const ipcDialogMessageBoxSchema: type_IpcValueSchema<type_DialogMessageBox> = ipcObject({
    command: ipcOptional(ipcString()),
    messageType: ipcLiteral("error", "warning", "info"),
    humanReadableMessages: ipcArray(ipcString()),
    rawMessages: ipcArray(ipcString()),
    buttons: ipcOptional(ipcArray(ipcDialogMessageBoxButtonSchema)),
    attachment: ipcOptional(ipcUnknown<any>()),
});

const ipcDialogInputBoxSchema: type_IpcValueSchema<type_DialogInputBox> = ipcObject({
    command: ipcString(),
    humanReadableMessages: ipcArray(ipcString()),
    buttons: ipcOptional(ipcArray(ipcDialogMessageBoxButtonSchema)),
    defaultInputText: ipcString(),
    attachment: ipcOptional(ipcUnknown<any>()),
    questionId: ipcOptional(ipcNumber()),
});

const ipcLogDataSchema: type_IpcValueSchema<type_logData> = ipcObject({
    timeMsSinceEpoch: ipcNumber(),
    profileName: ipcString(),
    type: ipcLiteral("fatal", "error", "warn", "info", "debug", "trace"),
    args: ipcAnyArray(),
});

const ipcFolderContentSchema: type_IpcValueSchema<type_folder_content> = ipcArray(ipcObject({
    name: ipcString(),
    type: ipcLiteral("file", "folder"),
    size: ipcNumber(),
    timeModified: ipcNumber(),
}));

const ipcDiagnosticDataSchema = ipcArray(ipcObject({
    msSinceEpoch: ipcNumber(),
    channelName: ipcString(),
    ip: ipcString(),
    port: ipcNumber(),
}));

const IpcMainProcToDispWinSchema = {
    "context-menu-command": ipcObject({
        command: ipcString(),
        subcommand: ipcOptional(ipcUnion(
            ipcString(),
            ipcArray(ipcString()),
            ipcTuple([ipcString(), ipcBoolean()]),
        )),
    }),
    "get-symbol-gallery-reply": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        pageNames: ipcArray(ipcString()),
        page: ipcNumber(),
        pageImages: ipcRecord(ipcString()),
    }),
    "load-db-file-contents-reply": ipcObject({
        dbFileName: ipcString(),
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        dbFileContents: ipcArray(ipcAnyRecord()),
    }),
    "new-channel-data": ipcObject({
        newDbrData: ipcBatch,
        // for the channels with missing samples: some are missing right before the samples with these indices
        incomplete: ipcOptional(ipcRecord(ipcArray(ipcNumber()))),
    }),
    "new-archive-data": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        channelName: ipcString(),
        startTime: ipcNumber(),
        endTime: ipcNumber(),
        // times and values, the value is NaN when a gap begins
        archiveData: ipcTuple([ipcArray(ipcNumber()), ipcArray(ipcNumberOrNaN)]),
    }),
    "channel-disconnected": ipcObject({
        channelName: ipcKey,
    }),
    // the IOC changed the access right of a connected channel
    "channel-access-right": ipcObject({
        channelName: ipcKey,
        accessRight: ipcNumber(),
    }),
    "new-tdl": ipcObject({
        newTdl: ipcTdlSchema,
        tdlFileName: ipcString(),
        // for relative file names in a display that is not saved yet
        baseFolder: ipcOptional(ipcString()),
        initialModeStr: ipcLiteral("editing", "operating"),
        editable: ipcBoolean(),
        externalMacros: ipcMacrosSchema,
        utilityType: ipcOptional(ipcUtilityTypeSchema),
        utilityOptions: ipcOptional(ipcAnyRecord()),
        updateId: ipcOptional(ipcNumber()),
        // this hidden window waits for a display, see WindowAgentsManager.preloadedDisplayWindowAgent
        isPreloadedWindow: ipcOptional(ipcBoolean()),
    }),
    "selected-profile-contents": ipcObject({
        contents: ipcAnyRecord(),
    }),
    "ca-get-result": ipcObject({ ...channelReply, newDbrData: ipcDbr }),
    "ca-get-meta-result": ipcObject({
        ...channelReply,
        newDbrGrData: ipcDbr,
        dataType: ipcNumber(),
        dataCount: ipcNumber(),
        serverAddr: ipcString(),
        accessRight: ipcNumber(),
    }),
    "ia-get-result": ipcIaResult,
    "ia-get-meta-result": ipcIaResult,
    "channel-io-result": ipcObject({
        channelName: ipcKey,
        ioId: ipcIoId,
        success: ipcBoolean(),
    }),
    "pva-get-meta-result": ipcObject({
        ...channelReply,
        pvaType: ipcAnyRecord(),
        accessRight: ipcNumber(),
        serverAddr: ipcString(),
    }),
    "pva-get-result": ipcObject({
        ...channelReply,
        pvaData: ipcUnknown<type_pva_value>("PVA data"),
    }),
    "dialog-show-message-box": ipcObject({
        info: ipcDialogMessageBoxSchema,
    }),
    "dialog-show-input-box": ipcObject({
        info: ipcDialogInputBoxSchema,
    }),
    "tdl-file-saved": ipcObject({
        newTdlFileName: ipcString(),
        saveId: ipcNumber(),
    }),
    // Nothing was written: the user has cancelled the file dialog, or the file cannot be written.
    "tdl-file-not-saved": ipcObject({
        saveId: ipcNumber(),
    }),
    // Nothing was written: the file has contents that this window has not read or saved, they would be lost.
    "ask-before-overwriting": ipcObject({
        tdlFileName: ipcString(),
        messages: ipcArray(ipcString()),
        // undefined if the window is about to close, or for a text file
        saveId: ipcOptional(ipcNumber()),
        // the Text Editor whose file it is, undefined if the window is about to close
        widgetKey: ipcOptional(ipcString()),
    }),
    "select-a-file-reply": ipcObject({
        options: ipcAnyRecord(),
        // undefined if the user has cancelled the dialog
        fileName: ipcOptional(ipcString()),
    }),
    "widget-specific-action": ipcObject({
        widgetKey: ipcString(),
        actionName: ipcString(),
    }),
    "local-font-names": ipcObject({
        localFontNames: ipcArray(ipcString()),
    }),
    "start-record-video": ipcObject({
        sourceId: ipcString(),
        folder: ipcString(),
    }),
    "window-will-be-closed": ipcObject({}),
    "request-epics-dbd-reply": ipcObject({
        widgetKey: ipcString(),
        menus: ipcAnyRecord(),
        recordTypes: ipcAnyRecord(),
    }),
    "show-about-tdm": ipcObject({
        info: ipcAboutInfoSchema,
    }),
    "terminal-command-result": ipcObject({
        widgetKey: ipcString(),
        ioId: ipcNumber(),
        command: ipcString(),
        result: ipcAnyArray(),
    }),
    "processes-info-reply": ipcObject({
        widgetKey: ipcString(),
        processesInfo: ipcArray(ipcObject({
            Type: ipcString(),
            "Window ID": ipcString(),
            Visible: ipcString(),
            "TDL file name": ipcString(),
            "Window name": ipcString(),
            Editable: ipcString(),
            "Uptime [second]": ipcNumber(),
            "Process ID": ipcNumber(),
            "CPU usage [%]": ipcNumber(),
            "Memory usage [MB]": ipcNumber(),
            Thumbnail: ipcString(),
            Script: ipcString(),
            "Script PID": ipcString(),
        })),
    }),
    "epics-stats-reply": ipcObject({
        widgetKey: ipcString(),
        epicsStats: ipcObject({
            udp: ipcAnyRecord(),
            tcp: ipcRecord(ipcAnyRecord()),
        }),
    }),
    "ca-snooper-data": ipcObject({
        data: ipcDiagnosticDataSchema,
    }),
    "ca-sw-data": ipcObject({
        data: ipcDiagnosticDataSchema,
    }),
    "text-file-contents": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        fileName: ipcString(),
        fileContent: ipcString(),
        readable: ipcBoolean(),
        writable: ipcBoolean(),
        encoding: ipcOptional(ipcTextEncodingSchema),
    }),
    "update-text-editor-file-name": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        fileName: ipcString(),
    }),
    "update-text-editor-modified-status": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        // of the request whose text is written
        saveId: ipcOptional(ipcNumber()),
    }),
    // the new lines of the log, oldest first
    "new-log": ipcObject({
        widgetKey: ipcString(),
        data: ipcArray(ipcLogDataSchema),
    }),
    "file-converter-command-reply": ipcObject({
        type: ipcLiteral("one-file-conversion-started", "one-file-conversion-finished", "all-file-conversion-finished"),
        widgetKey: ipcString(),
        srcFileName: ipcOptional(ipcString()),
        destFileName: ipcOptional(ipcString()),
        status: ipcLiteral("success", "converting", "failed"),
        timeDurationMs: ipcOptional(ipcNumber()),
    }),
    "fetch-folder-content-reply": ipcObject({
        widgetKey: ipcString(),
        // as in the request
        folderPath: ipcOptional(ipcString()),
        // the folder that was read, if the request had $HOME or ".." in it
        resolvedFolderPath: ipcOptional(ipcString()),
        folderContent: ipcFolderContentSchema,
        success: ipcOptional(ipcBoolean()),
    }),
    "file-browser-command-reply": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        command: ipcLiteral("change-item-name", "create-tdl-file", "create-folder"),
        folder: ipcOptional(ipcString()),
        oldName: ipcOptional(ipcString()),
        newName: ipcOptional(ipcString()),
        fullFileName: ipcOptional(ipcString()),
        fullFolderName: ipcOptional(ipcString()),
        success: ipcBoolean(),
    }),
    "fetch-thumbnail-reply": ipcObject({
        widgetKey: ipcString(),
        tdlFileName: ipcString(),
        image: ipcString(),
    }),
    "open-display-window-in-web-browser": ipcObject({
        displayWindowId: ipcString(),
    }),
    "get-media-content-reply": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        fullFileName: ipcString(),
        content: ipcString(),
    }),
    // whether the part of a video that starts here is in the file
    "save-video-file-reply": ipcObject({
        fileName: ipcString(),
        position: ipcOptional(ipcNumber()),
        isSaved: ipcBoolean(),
    }),
    // the stream of a camera at this address has ended or broken off
    "video-stream-ended": ipcObject({
        url: ipcString(),
    }),
    "pong": ipcObject({
        displayWindowId: ipcString(),
        id: ipcString(),
        time: ipcNumber(),
    }),
    "read-embedded-display-tdl-reply": ipcObject({
        displayWindowId: ipcString(),
        widgetKey: ipcString(),
        requestNumber: ipcNumber(),
        macros: ipcMacrosSchema,
        fullTdlFileName: ipcOptional(ipcString()),
        tdl: ipcOptional(ipcTdlSchema),
        tdlFileName: ipcString(),
    }),
    "bounce-back": ipcObject({
        eventName: ipcString(),
        data: ipcUnknown<any>(),
    }),
} as const satisfies Readonly<Record<string, type_IpcValueSchema<any>>>;

const IpcMainProcToMainWinSchema = {
    "after-main-window-gui-created": ipcObject({
        profiles: ipcAnyRecord(),
        profilesFileName: ipcString(),
        envDefault: ipcAnyRecord(),
        envOs: ipcAnyRecord(),
        logFileName: ipcString(),
        site: ipcString(),
    }),
    "after-profile-selected": ipcObject({
        profileName: ipcString(),
    }),
    "new-thumbnail": ipcObject({
        data: ipcRecord(ipcUnion(
            ipcOptional(ipcObject({
                image: ipcString(),
                windowName: ipcOptional(ipcString()),
                tdlFileName: ipcOptional(ipcString()),
            })),
            ipcLiteral(null),
        )),
        // all windows that are still open, any other one is removed from the gallery
        openWindowIds: ipcOptional(ipcArray(ipcString())),
    }),
    "update-ws-opener-port": ipcObject({
        newPort: ipcNumber(),
    }),
    "show-about-tdm": ipcObject({
        info: ipcAboutInfoSchema,
    }),
    "dialog-show-message-box": ipcObject({
        info: ipcDialogMessageBoxSchema,
    }),
    "dialog-show-input-box": ipcObject({
        info: ipcDialogInputBoxSchema,
    }),
    "window-will-be-closed": ipcObject({}),
    // sent after the profiles were saved
    "log-file-name": ipcObject({
        logFileName: ipcString(),
        profilesFileName: ipcString(),
        // the number of the request, "save-profiles-as" has none
        saveId: ipcOptional(ipcNumber()),
    }),
} as const satisfies Readonly<Record<string, type_IpcValueSchema<any>>>;

// ----------------------- exported API ---------------------

/**
 * Compile-time payload types inferred from the DisplayWindow-to-main-process
 * runtime schemas above. The schema registry is the single source of truth.
 */
export type IpcDispWinToMainProc = InferIpcEventMap<typeof IpcDispWinToMainProcSchema>;

/**
 * Compile-time payload types inferred from the MainWindow-to-main-process
 * runtime schemas above. Shared events reuse the same schema objects.
 */
export type IpcMainWinToMainProc = InferIpcEventMap<typeof IpcMainWinToMainProcSchema>;

/**
 * Compile-time payload types inferred from the main-process-to-DisplayWindow
 * runtime schemas above. The schema registry is the single source of truth.
 */
export type IpcMainProcToDispWin = InferIpcEventMap<typeof IpcMainProcToDispWinSchema>;

/** One row of the process table in the Profiles Viewer. */
export type type_process_info = IpcMainProcToDispWin["processes-info-reply"]["processesInfo"][number];

/**
 * Compile-time payload types inferred from the main-process-to-MainWindow
 * runtime schemas above. Shared events reuse the same schema objects.
 */
export type IpcMainProcToMainWin = InferIpcEventMap<typeof IpcMainProcToMainWinSchema>;

export const isIpcDispWinToMainProcEventName = (eventName: unknown): eventName is keyof IpcDispWinToMainProc => (
    hasOwnIpcEvent(IpcDispWinToMainProcSchema, eventName)
);

export const isIpcMainWinToMainProcEventName = (eventName: unknown): eventName is keyof IpcMainWinToMainProc => (
    hasOwnIpcEvent(IpcMainWinToMainProcSchema, eventName)
);

export const isIpcMainProcToDispWinEventName = (eventName: unknown): eventName is keyof IpcMainProcToDispWin => (
    hasOwnIpcEvent(IpcMainProcToDispWinSchema, eventName)
);

export const isIpcMainProcToMainWinEventName = (eventName: unknown): eventName is keyof IpcMainProcToMainWin => (
    hasOwnIpcEvent(IpcMainProcToMainWinSchema, eventName)
);

export function verifyIpcDispWinToMainProcEvent<K extends keyof IpcDispWinToMainProc>(eventName: K, data: unknown): asserts data is IpcDispWinToMainProc[K] {
    verifyIpcEvent(IpcDispWinToMainProcSchema, eventName, data);
}

export function verifyIpcMainWinToMainProcEvent<K extends keyof IpcMainWinToMainProc>(eventName: K, data: unknown): asserts data is IpcMainWinToMainProc[K] {
    verifyIpcEvent(IpcMainWinToMainProcSchema, eventName, data);
}

export function verifyIpcMainProcToDispWinEvent<K extends keyof IpcMainProcToDispWin>(eventName: K, data: unknown): asserts data is IpcMainProcToDispWin[K] {
    verifyIpcEvent(IpcMainProcToDispWinSchema, eventName, data);
}

export function verifyIpcMainProcToMainWinEvent<K extends keyof IpcMainProcToMainWin>(eventName: K, data: unknown): asserts data is IpcMainProcToMainWin[K] {
    verifyIpcEvent(IpcMainProcToMainWinSchema, eventName, data);
}
