/**
 * @packageDocumentation
 * 
 * This file is responsible for starting the main process of the application.
 * It handles command-line arguments, initializes logging, manages single instance locks,
 * and sets up inter-process communication.
 * 
 * It is the entry point for the Electron.js main process.
 * 
 * About opening a file:
 *  - In command line, run `./tdm abc.tdl` or `./tdm --attach -1 abc.tdl`
 *    create a new TDM instance to open the file
 *  - In command line, run `./tdm --attach abc.tdl` or `./tdm --attach -2 abc.tdl`
 *    try to attach file to an existing TDM instance, if there is no existing instance, create a new one
 *  - In command line, run `./tdm --attach 9527 abc.tdl`
 *    try to attach to an existing TDM instance whose listening port is 9527
 *    if this instance does not exist, create a new instance with this listening port
 *    if this listening port is already used by other applications, quit this TDM
 *  - `--attach` without a file
 *    only bring the main window of the existing TDM instance to the front
 *  - Double click the tdl file in GUI file manager
 *    same as `--attach -2` 
 *  - Drop a file to any TDM window
 *    open this file in this TDM instance
 *  - open a TDL file using `Open file` menu in TDM
 *    open this file in this TDM instance
 */


import { ArgParser } from "./arg/ArgParser";
import { app } from "electron";
import { Log } from "../common/Log";
import path from "path";

/**
 * "site" is defined in package.json. We can use this variable to add
 * customized settings or functionalities to TDM for the specific site.
 * 
 * For example, in "sns-office-user", the default profiles file is the 
 * `profiles-sns-office-user.json` located in the package. It contains a
 * `Archive` category which defines the EPICS archive for SNS.
 * 
 * Available sites: 
 *  - "" (empty), default site for general purpose of use
 *  - sns-office-engineer
 *  - sns-office-user
 */
import { site } from "../../package.json";
import { type_input_args } from "../common/types/IpcEventArgType";
import { isAnotherInstanceRunning, openTdlInFirstExistingInstance, openTdlInNewInstance, openTdlInSpecificExistingInstance, processArgsAttach, useOwnSessionData } from "./global/tdmInstances";
import { defaultWebsocketOpenerServerPort } from "./global/GlobalVariables";

/**
 * load command line arguments
 */
const args: type_input_args = ArgParser.parseArgs(process.argv, site);

// Electron 36+ defaults to GTK 4 on GNOME, which makes native context menus
// noticeably taller on some Linux desktops. GTK 3 keeps the desktop menus compact.
if (process.platform === "linux") {
    app.commandLine.appendSwitch("gtk-version", "3");
}

// Each plot of a display has a WebGL context of its own. The browser allows only 16 of them in a page, the plots
// before the last 16 would be blank.
app.commandLine.appendSwitch("max-active-webgl-contexts", "100");

// When the graphics process is lost twice within two minutes, the browser does not allow WebGL for any page any more.
// All plots would stay blank until TDM is started again.
app.disableDomainBlockingFor3DAPIs();

// The plots need WebGL. Without a usable graphics card, for example in a virtual machine, on a remote desktop, or after
// the graphics process has crashed several times, the browser only draws them in software if it is told so.
app.commandLine.appendSwitch("enable-unsafe-swiftshader");

// Since Chromium 144 this is also needed after crashes. The user may have asked for other features.
const features = app.commandLine.getSwitchValue("enable-features");
app.commandLine.appendSwitch("enable-features", [features, "AllowSoftwareGLFallbackDueToCrashes"].filter((name) => name !== "").join(","));

// ignore ssl error
app.commandLine.appendSwitch("ignore-certificate-errors");
app.commandLine.appendSwitch("allow-insecure-localhost", "true");

/**
 * Print TDM banner in command line. 
 * 
 * It includes version number, build date, and the commit hash of the current version. It also provides a
 * help on how to use TDM.
 */
ArgParser.printTdmBanner();

/**
 * Only the first TDM instance gets the lock. The web server does not count, it cannot open the files from the file manager.
 */
let isLockRefused = false;
if (args["mainProcessMode"] === "desktop") {
    if (process.platform === "darwin") {
        // If this TDM talks with another one before Electron is ready, it never gets ready on macOS: TDM would run without
        // a window. But the folder for the data of the browser must be known before.
        if (isAnotherInstanceRunning()) {
            useOwnSessionData();
        }
        void app.whenReady().then(() => app.requestSingleInstanceLock());
    } else {
        isLockRefused = !app.requestSingleInstanceLock();
    }
}

/**
 * Here is the site-specific profile file
 */
if (site === "sns-office-user") {
    args["settings"] = path.join(__dirname, "../common/resources/profiles/profiles-sns-office-user.json");
} // add more site-specific profiles here


console.error = console.log;
Log.info('-1', "Input arguments:", args);


processArgsAttach(args);

// not for a TDM that only hands over its files
if (isLockRefused && args["attach"] !== -2) {
    useOwnSessionData();
}

if (args["attach"] === -1) {
    // `--attach`'s role ends, use a real port
    args["attach"] = defaultWebsocketOpenerServerPort;
    openTdlInNewInstance(args);
} else if (args["attach"] === -2) {
    const openInFirstInstance = () => {
        const success = openTdlInFirstExistingInstance(args);
        if (success === true) {
            // do nothing, the file is opened in another instance, this instance quits
            process.exit()
        } else {
            // there was no existing instance, open a new instance
            // `--attach`'s role ends, use a real port
            args["attach"] = defaultWebsocketOpenerServerPort;
            openTdlInNewInstance(args);
        }
    };
    if (process.platform === "darwin") {
        // it talks with the other TDM, see above
        void app.whenReady().then(openInFirstInstance);
    } else {
        openInFirstInstance();
    }
} else if (args["attach"] > 0 && args["attach"] < 65536) {
    // asynchronously try to open the file in a specific existing instance
    openTdlInSpecificExistingInstance(args).then((success: boolean) => {
        if (success === true) {
            // do nothing, the file is opened in another instance, this instance quits
            process.exit()
        } else {
            // open a new instance with this particular port number
            // if this port is occupied by other applications, quit
            openTdlInNewInstance(args);
        }
    });
} else {
    // this situation should never happen because ArgParser has already handled wrong args["attach"] values
    Log.fatal('-1', `Wrong args["attach"] value ${args["attach"]}`);
    process.exit(1)
}
