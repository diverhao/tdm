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
import { openTdlInFirstExistingInstance, openTdlInNewInstance, openTdlInSpecificExistingInstance, processArgsAttach } from "./global/tdmInstances";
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

/**
 * Print TDM banner in command line. 
 * 
 * It includes version number, build date, and the commit hash of the current version. It also provides a
 * help on how to use TDM.
 */
ArgParser.printTdmBanner();

/**
 * `true` for the first TDM instance 
 * 
 * `false` for the later TDM instances
 *
 * The web server does not count, it cannot open the files from the file manager.
 */
if (args["mainProcessMode"] === "desktop") {
    app.requestSingleInstanceLock();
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

if (args["attach"] === -1) {
    // `--attach`'s role ends, use a real port
    args["attach"] = defaultWebsocketOpenerServerPort;
    openTdlInNewInstance(args);
} else if (args["attach"] === -2) {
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
