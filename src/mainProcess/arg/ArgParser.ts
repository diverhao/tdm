import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import { defaultWebServerPort, webFullAccessOption } from "../global/GlobalVariables";
import { Log, type_log_levels } from "../../common/Log";
import { generateAboutInfo } from "../global/GlobalMethods";
import { type_input_args } from "../../common/types/IpcEventArgType";
import { type_macros_tdl } from "../../common/types/type_widget_tdl";

const dashdashMacros = `--macros`;
const dashdashSettings = `--settings`;
const dashdashProfile = `--profile`;
const dashdashAlsoOpenDefaults = `--also-open-defaults`;
const dashdashHttpServerPort = `--http-server-port`;
const dashdashAttach = `--attach`;
const dashdashHelp = `--help`;
const dashdashLogLevel = `--log-level`;
const dashdashLogStackTrace = `--log-stack-trace`;
const dashMainProcessMode = `--main-process-mode`; // "web" | "desktop"
const dashdashHttpServerBasePath = `--http-server-base-path`;
const tdmOptions = [
    dashdashMacros, dashdashSettings, dashdashProfile, dashdashAlsoOpenDefaults, dashdashHttpServerPort, dashdashAttach, dashdashHelp,
    dashdashLogLevel, dashdashLogStackTrace, dashMainProcessMode, dashdashHttpServerBasePath, webFullAccessOption,
];

export class ArgParser {
    static printHelp = () => console.log(`
TDM [options]

Options:
  --help                                  Show this help
  --attach 9527                           Open the TDL files in an exisiting TDM process 9527
                                          The TDM process number is uniqe across the operating system
                                          It can be found on the TDM main window
                                          If this option is absent, it will open a new TDM instance
  --attach                                Open the TDL files in the first opened TDM instance. If there is no 
                                          TDL instance running, create a new one.
                                          Without a file, both forms only bring the main window of that TDM to the front
  --settings /home/ringop/custom.json     Profiles file
                                          If this option is absent, it will load $HOME/.tdm/profiles.json
  --profile "Control Room"                The profile that will be selected
                                          If this options is absent, the user needs to select a profile manually in GUI.
                                          Together with TDL files, and for the web server, TDM uses the first profile
  --macros "SYS=ring, SUB_SYS=bpm"        Macros for all the TDL files in this TDM instance,
                                          also for files that are opened by hand
  --log-level level                       Log level in main process, could be fatal, error, warn, info, debug, or trace
  --log-stack-trace                       If the log prints stack trace
  --also-open-defaults                    Open default TDL files for the selected profile
                                          If this option is absent, default TDL files are not opened 
  --main-process-mode web                 Run the web server
  --http-server-base-path "/abc"          http server's base path, http://127.0.0.1:3000/abc
  --http-server-port 3000                 Web server port if the main process mode is web
  --web-full-access                       In web mode, let every visitor run commands and the scripts of displays,
                                          and read and write all files that the account of this TDM can use
                                          If this option is absent, commands and scripts are refused, and only the files
                                          in these folders and their subfolders can be used: File Browser bookmarks,
                                          folders of the default TDL files, default search paths
  navwogif.tdl /home/ringop/main.tdl      TDL file names

-----------------------------------------------
`);

    static parseArgs = (argv: string[], site: string) => {
        this.printHelp();
        const result: type_input_args = {
            macros: [],
            settings: path.join(`${os.homedir()}`, ".tdm/profiles.json"),
            profile: "",
            alsoOpenDefaults: false,
            fileNames: [],
            attach: -1,
            flexibleAttach: true,
            cwd: process.cwd(),
            mainProcessMode: "desktop",
            httpServerPort: defaultWebServerPort,
            httpServerBasePath: "/",
            site: site,
        };

        // the process.argv is different for development mode and packaged TDM
        // in development mode: ["/path/to/Electron", ".", ...other-args]
        // after packaging: ["/path/to/tdm", ...other-args]
        let ii0 = 1;
        if (argv[1] === ".") {
            ii0 = 2;
        }

        for (let ii = ii0; ii < argv.length; ii++) {
            const arg = argv[ii];

            // take the next argument as the value of this option
            // if there is no value, the next argument remains to be parsed as an option by itself
            const takeValue = (isOption = (text: string) => text.startsWith("-")): string => {
                const value = argv[ii + 1];
                if (value === undefined || isOption(value)) {
                    throw new Error("the value is missing");
                }
                ii++;
                return value;
            };

            // one wrong option must not discard the others
            try {
                if (arg === dashdashMacros) {
                    result["macros"] = this.parseMacros(takeValue());
                } else if (arg === dashdashHelp) {
                    // the help is already printed
                    // do not use app.quit(), that will continue the electron for a while
                    process.exit();
                } else if (arg === dashdashSettings) {
                    result["settings"] = takeValue();
                } else if (arg === dashdashProfile) {
                    // the name of a profile can begin with a dash
                    result["profile"] = takeValue(text => tdmOptions.includes(text));
                } else if (arg === dashdashLogLevel) {
                    this.parseLogLevel(takeValue());
                } else if (arg === dashdashLogStackTrace) {
                    this.parseLogStackTrace();
                } else if (arg === dashdashHttpServerBasePath) {
                    result["httpServerBasePath"] = takeValue();
                } else if (arg === dashdashAttach) {
                    const port = this.parseAttach(argv[ii + 1]);
                    if (port === undefined) {
                        // "--attach" without a port: try to attach to the first existing instance
                        result["attach"] = -2;
                    } else {
                        ii++;
                        result["attach"] = port;
                    }
                    // only a port that the user has chosen must be free
                    result["flexibleAttach"] = result["attach"] < 0;
                } else if (arg === dashdashAlsoOpenDefaults) {
                    result["alsoOpenDefaults"] = true;
                } else if (arg === dashdashHttpServerPort) {
                    result["httpServerPort"] = this.parseHttpServerPort(takeValue());
                } else if (arg === dashMainProcessMode) {
                    result["mainProcessMode"] = this.parseMainProcessMode(takeValue());
                } else if (arg === webFullAccessOption) {
                    result["webFullAccess"] = true;
                } else if (arg.startsWith("-")) {
                    // Chromium has already read its own switches, e.g. --no-sandbox
                    Log.info("Command line switch", arg, "is not a TDM option.");
                } else {
                    // file names, the file manager of a Linux desktop passes them as file:// addresses
                    result.fileNames.push(/^file:\/\//i.test(arg) ? fileURLToPath(arg) : arg);
                }
            } catch (e) {
                Log.error("Ignored command line option", arg, `${e}`);
            }
        }
        return result;
    };

    static parseHttpServerPort = (httpServerPortRawStr: string) => {
        const httpServerPort = Number(httpServerPortRawStr);
        if (Number.isInteger(httpServerPort) && httpServerPort >= 1 && httpServerPort <= 65535) {
            return httpServerPort;
        }
        throw new Error(`${httpServerPortRawStr} is not a port number between 1 and 65535`);
    };

    /**
     * there are only 2 modes: desktop and web
     */
    static parseMainProcessMode = (modeRawStr: string) => {
        if (modeRawStr === "desktop" || modeRawStr === "web") {
            return modeRawStr;
        }
        throw new Error(`${modeRawStr} is not a main process mode`);
    };

    static parseLogLevel = (logLevelRawStr: string) => {
        const logLevel = type_log_levels[logLevelRawStr as keyof typeof type_log_levels];
        // a number in text form finds the name of the level, not the level
        if (typeof logLevel === "number") {
            Log.setLogLevel(logLevel);
        } else {
            Log.error("Error parsing --log-level argument", logLevelRawStr);
        }
    }

    static parseLogStackTrace = () => {
        Log.setUseStackTrace(true);
    }

    /**
     * Parse the macros separated by commas and/or spaces, e.g. "SYS=ring, SUB_SYS=bpm"
     *
     * A new macro starts only at a separator that is followed by `NAME=`, so a value
     * may be empty and may contain spaces, commas and "=". A value in double quotes may also contain `, NAME=`.
     */
    static parseMacros = (macrosRawStr: string) => {
        const result: type_macros_tdl = [];
        // inside a quoted value "\0" stands for a "=" and "\x01" for a ",", a command line does not contain them
        const macrosRawArray = macrosRawStr
            .replace(/=\s*"[^"]*"(?=[,\s"]|$)/g, (quotedValue) => "=" + quotedValue.slice(1).replaceAll("=", "\0").replaceAll(",", "\x01"))
            .replaceAll(`"`, "")
            .split(/[,\s]+(?=[^,\s=]+\s*=)/);
        for (const macroRaw of macrosRawArray) {
            const macro = macroRaw.replace(/^[,\s]+|[,\s]+$/g, "");
            if (macro === "") {
                continue;
            }
            const equalIndex = macro.indexOf("=");
            if (equalIndex < 1) {
                Log.error("Ignored macro", macro, "in --macros, it is not in the form of NAME=value");
                continue;
            }
            result.push([macro.substring(0, equalIndex).trim(), macro.substring(equalIndex + 1).replaceAll("\0", "=").replaceAll("\x01", ",").trim()]);
        }
        return result;
    };

    /**
     * Parse the argument after "--attach".
     *
     * Only a whole number is a port. It can only be -1, -2, or a number between 1 and 65535, otherwise
     * quit the application.
     *
     * @returns undefined if the argument is not a port, e.g. a file name or another option
     */
    static parseAttach = (portRawStr: string | undefined): number | undefined => {
        if (portRawStr === undefined || !/^-?\d+$/.test(portRawStr.trim())) {
            return undefined;
        }
        const port = parseInt(portRawStr);
        if ((port > 0 && port < 65536) || port === -1 || port === -2) {
            // "--attach 9527"
            return port;
        }
        // "--attach 99999"
        Log.fatal(`Wrong --attach argument ${portRawStr}, quit TDM.`);
        process.exit(1);
    };

    static printTdmBanner = () => {
        const aboutInfo = generateAboutInfo();
        console.log(`
-----------------------------------------------
      Welcome to use TDM Display Manager
      Version: ${aboutInfo["Version"]}
      Build Date: ${aboutInfo["Build Date"]}
      Based on Electron.js ${aboutInfo["Electron"]}, 
               Node.js ${aboutInfo["Node.js"]} and 
               Chromium ${aboutInfo["Chromium"]}
      License: ${aboutInfo["License"]}
-----------------------------------------------
`)
    };
}
