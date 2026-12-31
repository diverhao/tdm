import WebSocket from "ws";
import { app } from "electron";
import * as fs from "fs";
import path from "path";
import os from "os";
import { isRemotePath } from "../../common/GlobalMethods";
import { Log } from "../../common/Log";
import { type_input_args } from "../../common/types/IpcEventArgType";
import { execSync } from "child_process";
import { MainProcess } from "../mainProcess/MainProcess";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";

/**
 * @packageDocumentation
 *
 * Several TDM instances can run on one computer. The functions in this file find out in which one the files from the
 * command line or from the file manager are opened, and open files that another instance asks for.
 */

// ------------------------- command line --------------------------

function getParentProcessName() {
    if (process.platform === "win32") {
        try {
            const pid = process.ppid; // Get Parent Process ID
            // TDM waits for this command at each start: skip the user's PowerShell profile, ask only for this process, do not wait forever
            const output = execSync(
                `powershell -NoProfile -NonInteractive -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine"`,
                { timeout: 3000, windowsHide: true }
            ).toString().trim();
            return output; // Extract the parent process name
        } catch (err) {
            return null;
        }
    } else if (process.platform === "linux") {
        try {
            const ppid = process.ppid; // Get Parent Process ID
            const cmdline = fs.readFileSync(`/proc/${ppid}/cmdline`, 'utf-8');
            return cmdline.split('\0')[0]; // Extract the executable name
        } catch (err) {
            return null; // If there's an error, return null
        }
    } else {
        return null;
    }
}

/**
 * Test the first item of a process's command line, e.g. "/usr/bin/zsh", or "-bash" for a login shell.
 *
 * "sshd: user" is the parent of a command that is run by `ssh host command`.
 */
export const isShellProcessName = (processName: string): boolean => {
    return /^-?(bash|rbash|zsh|fish|sh|dash|ash|tcsh|csh|ksh|mksh)$|^sshd/.test(path.basename(processName));
}

function isStartedFromShell() {
    // bash, zsh, caja, ...
    const parentProcess = getParentProcessName();
    if (process.platform === "win32") {
        return !parentProcess?.toLowerCase().includes("explorer.exe");
    } else if (process.platform === "linux") {
        return parentProcess !== null && (process.stdin.isTTY || isShellProcessName(parentProcess));
    } else {
        return false;
    }
}

/**
 * if the TDL file is opened in GUI file manager in Linux or Windows, modify `args["attach"]` to -2
 * 
 * When we double-click a TDL file in file manager, TDM will first try to open this file
 * in the existing instance. If it cannot find one, then create a new TDM instance.
 * 
 *  - on MacOS, it is handled by "open-file" event listener
 *  - on Linux or Windows, it is handled by "second-instance" event listener
 * 
 * An explicit `--attach` option always wins. The web server never attaches to a desktop TDM. A start with a profile or a
 * profiles file comes from a launcher or a script, not from a double click. It must not end up in another profile.
 */
export const processArgsAttach = (args: type_input_args, argv: string[] = process.argv) => {
    if (process.platform !== "linux" && process.platform !== "win32") {
        return;
    }
    if (args["mainProcessMode"] !== "desktop" || ["--attach", "--profile", "--settings"].some((option) => argv.includes(option))) {
        return;
    }
    if (isStartedFromShell() === false) {
        Log.info("This TDM process is invoked by opening a file from file manager.")
        args["attach"] = -2; // -2 means we are trying to open file from file manager
    }
}

// ------------------------- data of the browser --------------------------

const isProcessRunning = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        // the process of another user
        return (e as NodeJS.ErrnoException).code === "EPERM";
    }
};

/**
 * Whether another TDM has the lock of Electron, without asking for the lock. On macOS and Linux it is a link to a name with
 * the computer and the process.
 */
export const isAnotherInstanceRunning = (): boolean => {
    try {
        const owner = fs.readlinkSync(path.join(app.getPath("userData"), "SingletonLock"));
        const separator = owner.lastIndexOf("-");
        // a process of another computer cannot be checked, both have the same home folder
        return owner.slice(0, separator) !== os.hostname() || isProcessRunning(Number(owner.slice(separator + 1)));
    } catch {
        // there is no lock
        return false;
    }
};

/** The logins of the user in web pages. The file is in use by the other TDM, so this can fail. */
const copyCookies = (toFolder: string) => {
    // the second one is on Windows
    for (const name of ["Cookies", path.join("Network", "Cookies")]) {
        const file = path.join(app.getPath("userData"), name);
        try {
            if (fs.existsSync(file)) {
                fs.mkdirSync(path.dirname(path.join(toFolder, name)), { recursive: true });
                fs.copyFileSync(file, path.join(toFolder, name));
            }
        } catch (e) {
            Log.info("The user must log in again in the web pages of this TDM", e);
        }
    }
};

/** Remove the folders of processes that have ended. Those of another computer with the same home folder are kept for 30 days. */
const removeOldSessionData = (parent: string) => {
    const prefix = `${os.hostname()}-`;
    for (const name of fs.readdirSync(parent)) {
        const folder = path.join(parent, name);
        const pid = /-(\d+)$/.exec(name)?.[1];
        if (pid === undefined) {
            continue;
        }
        // the name of another computer can begin with the name of this one
        const isOwnComputer = name === `${prefix}${pid}`;
        const isOld = isOwnComputer ? !isProcessRunning(Number(pid)) : Date.now() - fs.lstatSync(folder).mtimeMs > 30 * 24 * 3600 * 1000;
        if (isOld) {
            fs.rm(folder, { recursive: true, force: true }, () => { });
        }
    }
};

/**
 * Keep the caches and databases of the browser apart from the ones of the TDM that is already running. The browser waits one
 * second for a database that is in use: the first window would be blank for so long, and TDM would end later.
 *
 * TDM itself stores nothing there. So the folder is only for this process, and the next TDM removes it. Web pages know the
 * logins of the first TDM, a login made here is forgotten at the end. It must be set before Electron is ready.
 */
export const useOwnSessionData = () => {
    const parent = path.join(app.getPath("userData"), "Other Instances");
    const folder = path.join(parent, `${os.hostname()}-${process.pid}`);
    try {
        // an earlier process can have had the same number
        fs.rmSync(folder, { recursive: true, force: true });
        fs.mkdirSync(folder, { recursive: true });
        copyCookies(folder);
        app.setPath("sessionData", folder);
        removeOldSessionData(parent);
    } catch (e) {
        // it only takes longer
        Log.info("This TDM uses the browser data of the other TDM", e);
    }
};

// ------------------------- open files at start --------------------------

/**
 * open the file in existing TDM instance, invoked only when `args["attach"] === -2`
 * 
 * (1) if there is no existing TDM instance running, simply return, the file will be opened in this instance
 * 
 * (2) if there is already one or more TDM instance running, 
 *     open files in the 1st TDM instance that is already running,
 *     and quit this current TDM
 * 
 * @returns `true` if the file is opened in another instance and this instance is quit; 
 *          `false` if there is no existing TDM instance running
 */
export const openTdlInFirstExistingInstance = (args: type_input_args): boolean => {
    if (args["mainProcessMode"] === "web") {
        return false;
    }

    const isFirstInstance = app.requestSingleInstanceLock();
    if (isFirstInstance === true) {
        // (1)
        Log.info("This was no exisiting instance running. Actually this is the first instance. We will open the files in here.")
        return false;
    } else {
        // (2)
        Log.info("TDL files are goning to be opened in another instance. We will terminate this instance.")
        // a file that is not in the working directory may be in the search paths of the profile
        const fileNames = args["fileNames"].map((fileName) => {
            const fullFileName = path.join(args["cwd"], fileName);
            const isRelative = !path.isAbsolute(fileName) && !isRemotePath(fileName);
            return isRelative && fs.existsSync(fullFileName) ? fullFileName : fileName;
        });
        // Only what the other instance uses, see isInputArgs(). Electron delivers nothing at all if this object has 9 to 13
        // entries: their number is the last byte of the message, and Electron removes white space there.
        const { macros, cwd, profile, alsoOpenDefaults } = args;
        // When several instances start together, or when the other one ends just now, this one can get the lock here. Then
        // nobody else has the files.
        return !app.requestSingleInstanceLock({ fileNames, macros, cwd, profile, alsoOpenDefaults });
    }
}

/**
 * Open TDL files in a specific TDM instance which is identified by the WebSocket opener port.
 * 
 * The file names are sent as they are, together with the working directory of this process. The other
 * instance looks for a relative file name in this directory first, then in the search paths of its profile.
 *
 * @param args The command line arguments containing the `attach` port number.
 * 
 * @returns A promise that resolves to `true` if the file is opened in another instance, then this instance quits;
 *         `false` if there is no existing TDM instance running on the specified port.
 * 
 */
export const openTdlInSpecificExistingInstance = (args: type_input_args): Promise<boolean> => {
    const port = args["attach"];
    if (args["mainProcessMode"] === "web") {
        return Promise.resolve(false);
    }

    return new Promise<boolean>((resolve) => {
        // (1) connect to the websocket port
        // it is a temporary websocket client, telling another TDM process
        // that I want to do something on your process, then I'll close and quit after
        // sending out the message.
        const ws = new WebSocket(`ws://127.0.0.1:${port}`);

        // after the answer is known the socket must be closed: a slow TDM instance must not
        // open the files later, because this instance is going to open them
        let finished = false;
        const finish = (success: boolean) => {
            if (finished) {
                return;
            }
            finished = true;
            clearTimeout(timer);
            ws.terminate();
            resolve(success);
        };

        const timer = setTimeout(() => {
            Log.info('-1', `No answer from the TDM instance listening on port ${port}`);
            finish(false);
        }, 1000);

        ws.on("open", () => {
            // (2) send the parsed command line arguments
            ws.send(JSON.stringify(args));
            Log.info('-1', `Send data to WebSocket Opener Sever port ${port}`);
        });
        ws.on("close", () => {
            if (!finished) {
                Log.info('-1', "Socket closed by server");
                finish(false);
            }
        });
        ws.on("error", (err: Error) => {
            if (!finished) {
                Log.error('-1', err);
                finish(false);
            }
        });
        ws.on("message", (data: WebSocket.RawData) => {
            try {
                // (3) the message is delivered, this instance can quit
                const answer = JSON.parse(data.toString());
                if (answer?.["messageDelivered"] === "success") {
                    Log.info('-1', `The message is successfully delivered to the TDM instance listening on port ${port}. This instance is going to quit.`);
                    finish(true);
                } else if (answer?.["messageDelivered"] === "refused") {
                    // this instance quits, too, because its port is in use
                    Log.error('-1', `The TDM instance listening on port ${port} cannot open the files: ${answer["reason"]}`);
                    finish(false);
                }
            } catch (e) {
                Log.error('-1', "Unexpected answer from the TDM instance listening on port", port, e);
                finish(false);
            }
        });
    });
}

/**
 * Open tdl files in a new TDM instance
 * 
 * For this newly created instance, it listens to the "open-file" for TDL files
 * opened in MacOS file manager, and to "second-instance" for TDL files opened in
 * Linux and Windows file managers.
 * 
 * @param args The command line arguments for the new TDM instance.
 */
export const openTdlInNewInstance = (args: type_input_args) => {

    /**
     * Only emitted on MacOS when double click the TDL file in Finder
     *
     * The tdl file is opened in TDM's first instance
     * 
     * @param filePath the path of the TDL file to be opened in another TDM instance.
     *                 It is passed in by MacOS Finder, it is always an absolute path.
     */
    app.on("open-file", (event: any, filePath: string) => {
        event.preventDefault();
        // a file that starts TDM comes before Electron is ready, that is too early for the lock, see startMainProcess.ts
        void app.whenReady().then(() => {
            // this instance is the first instance of TDM
            if (app.requestSingleInstanceLock() === true) {
                openTdlFilesAsRequestedByAnotherInstance([filePath], mainProcess);
            }
        });
    })


    /** 
     * This event will be emitted inside the primary TDM instance
     * when a second/third/... TDM instance is being opened from command line or file manager,
     * and that instance is calling app.requestSingleInstanceLock()
     * 
     * If `requestSingleInstanceLock()` contains no argument, this event listener will ignore the event
     * 
     * If `requestSingleInstanceLock()` contains an argument, it will be passed to this event listener as 
     * `argsFrom2ndInstance`.
     * 
     * (1) if the file is opened in command line, it should always sends null out,
     *     then this TDM instance does nothing
     * 
     * (2) if the files are opened in GUI file browser, or with `--attach`, it sends its command line arguments,
     *     this TDM instance will open all files. Without a file, only the main window comes to the front
     *
     * (3) an older version of TDM only sends the file names
     *
     * @param argsFrom2ndInstance The arguments passed from the second TDM instance.
     */
    app.on('second-instance', (event: any, argv: any, workingDirectory: any, argsFrom2ndInstance: any) => {

        Log.info("\n\n second instance requests: \n\n", argsFrom2ndInstance)

        // (1)
        if (!argsFrom2ndInstance) {
            return;
        }

        // (2)
        if (isInputArgs(argsFrom2ndInstance)) {
            mainProcess.getWsOpenerServer().handleMessage(argsFrom2ndInstance);
            return;
        }

        // (3)
        const fileNames: unknown = argsFrom2ndInstance["fileNames"];
        if (!isStringArray(fileNames)) {
            Log.error("The file paths provided by the 2nd instance are not valid.");
        } else if (fileNames.length > 0) {
            openTdlFilesAsRequestedByAnotherInstance(fileNames, mainProcess);
        } else {
            bringUpMainWindowAsRequestedByAnotherInstance(mainProcess);
        }
    });

    const mainProcess = new MainProcess(args);
}

// ------------------------- requests from another instance --------------------------

const isStringArray = (value: unknown): value is string[] => {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
};

/**
 * Check the fields that are used to open the files. The others are ignored by this TDM.
 */
export const isInputArgs = (message: unknown): message is type_input_args => {
    if (typeof message !== "object" || message === null) {
        return false;
    }
    const args = message as Partial<type_input_args>;
    return isStringArray(args["fileNames"])
        && Array.isArray(args["macros"]) && args["macros"].every((macro) => isStringArray(macro) && macro.length === 2)
        && typeof args["cwd"] === "string"
        && typeof args["profile"] === "string"
        && typeof args["alsoOpenDefaults"] === "boolean";
};

/**
 * @param requestedProfile the name of the profile in the request, or ""
 *
 * @returns why no profile can be started for the files of another instance, undefined if there is no problem
 */
export const findProfileProblem = (mainProcess: MainProcess, requestedProfile: string): string | undefined => {
    const profiles = mainProcess.getProfiles();
    if (profiles.getSelectedProfile() !== undefined) {
        // the requested one is ignored
        return undefined;
    }
    if (requestedProfile !== "") {
        return profiles.canBeSelected(requestedProfile) ? undefined : `The profile ${requestedProfile} does not exist.`;
    }
    return profiles.getFirstProfileName() === "" ? "There is no profile. Create a profile in the main window first." : undefined;
};

const isFullPath = (filePath: string): boolean => {
    if (path.isAbsolute(filePath) || isRemotePath(filePath)) {
        return true;
    }
    Log.error(`The file path ${filePath} is not an absolute path. Cannot open it.`);
    return false;
}

/**
 * Another TDM instance was started with `--attach`, or from the file manager, but without a file
 */
export const bringUpMainWindowAsRequestedByAnotherInstance = (mainProcess: MainProcess): Promise<void> => {
    return app.whenReady().then(async () => {
        if (process.platform === "darwin") {
            // the terminal is in front, a window can only come to the front of its own application
            app.focus({ steal: true });
        }
        await mainProcess.getWindowAgentsManager().bringUpMainWindow();
    }).catch((e) => {
        Log.error("Cannot bring the main window to the front.", e);
    });
}

/**
 * open tdl files as requested by another TDM instance
 *
 * (1) the paths must be absolute paths if they are provided by other than args
 *
 * (2) if the current TDM instance has not selected a profile, then honor the requested profile
 *
 * (3) if already selected a profile, then ignore the requested profile
 *
 * @param filePaths ignored if there are args, they have their own file names
 */
export const openTdlFilesAsRequestedByAnotherInstance = (filePaths: string[], mainProcess: MainProcess, args?: type_input_args): Promise<void> => {

    // "blocks" until the app is ready
    return app.whenReady().then(async () => {

        // (1)
        const fileNames = args === undefined ? filePaths.filter(isFullPath) : args["fileNames"];
        if (args === undefined && fileNames.length === 0) {
            return;
        }

        if (mainProcess.getMainProcessMode() !== "desktop") {
            Log.error("Cannot open TDL files requested by another TDM instance, a web server has no window on this computer.");
            return;
        }

        // the command line of this TDM comes here, too, and must not wait for itself
        if (args !== mainProcess.getRawArgs()) {
            await mainProcess.waitForCommandLineProfile();
        }
        const profiles = mainProcess.getProfiles();
        const selectedProfile = profiles.getSelectedProfile();

        const cwd = args === undefined ? "" : args["cwd"];
        const macros = args === undefined ? [] : args["macros"];

        if (selectedProfile === undefined) {
            // (2)
            const passedProfileName = args === undefined ? "" : args["profile"];
            const problem = findProfileProblem(mainProcess, passedProfileName);
            if (problem !== undefined) {
                Log.error("Cannot open TDL files", fileNames, problem);
                mainProcess.getWindowAgentsManager().getMainWindowAgent()?.showError([`Failed to open file ${fileNames.join(", ")}`], [problem]);
                return;
            }
            const profileName = passedProfileName || profiles.getFirstProfileName();

            await mainProcess.initializeFromProfile(profileName, {
                macros: macros,
                cwd: cwd,
                fileNames: fileNames,
                settings: "", // ignored
                profile: profileName, // ignored, will use profileName
                alsoOpenDefaults: args === undefined ? false : args["alsoOpenDefaults"],
                attach: -1, // ignored as the attach port is set when the MainProcesses is created
                flexibleAttach: true, // ignored, same reason as above
                httpServerPort: 3000, // ignored, same reason as above
                httpServerBasePath: "/",
                site: "", // ignored
                mainProcessMode: "desktop", // this function is called only in desktop mode
            });
        } else {
            // (3)
            if (!await mainProcess.isProfileReady()) {
                // the main window shows why
                Log.error("Cannot open TDL files", fileNames, "because the profile could not be started.");
                return;
            }
            const mode = "operating"; // always operating
            const editable = `${selectedProfile.getEntry("EPICS Custom Environment", "Manually Opened TDL Editable")}`.toUpperCase() === "YES";
            // relative file names are relative to the folder where the other instance was started
            const currentTdlFolder = cwd === "" ? undefined : cwd;
            const windowAgentsManager = mainProcess.getWindowAgentsManager();
            const mainWindowAgent = windowAgentsManager.getMainWindowAgent();
            if (mainWindowAgent === undefined) {
                // the main window may be closed while the displays are still open
                const displayWindowAgent = Object.values(windowAgentsManager.getAgents()).find((agent) =>
                    agent instanceof DisplayWindowAgent && windowAgentsManager.isRegularWindow(agent)
                );
                await windowAgentsManager.createDisplayWindows(fileNames, mode, editable, mainProcess.addCommandLineMacros(macros), currentTdlFolder, displayWindowAgent?.getId());
                return;
            }
            await mainWindowAgent.getMainWindowFile().openTdlFiles({
                tdlFileNames: fileNames,
                mode: mode,
                editable: editable,
                // external macros: user-provided and parent display macros
                macros: macros,
                currentTdlFolder: currentTdlFolder,
                windowId: mainWindowAgent.getId(),
            });
        }
    }).catch((e) => {
        Log.error("Cannot open the requested TDL files.", e);
    });
}
