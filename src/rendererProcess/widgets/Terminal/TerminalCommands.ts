import { ChannelSeverity, stringifyChannelData } from "../../../common/Epics";
import { joinFilePath } from "../../../common/filePath";
import { Log } from "../../../common/Log";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { Terminal } from "./Terminal";
import type { TerminalFiles } from "./TerminalFiles";
import { TerminalLineEditor } from "./TerminalLineEditor";

/** A command or a completion that is in work. After Ctrl-c it goes on in the background, but prints and writes nothing. */
export type type_Terminal_job = {
    cancelled: boolean;
    print: (text: string) => void;
};

/** "goes on": it is active until Ctrl-c or the next command, there is no prompt or a different one. */
type type_Terminal_commandResult = void | "goes on" | "syntax error";

type type_Terminal_command = {
    /** Whether text may follow the name of the command. */
    takesArgument?: boolean;
    /** In the web mode the files are not on the computer of the user. */
    desktopOnly?: boolean;
    /** @param argument the text behind the name of the command, without blanks around it */
    execute: (argument: string, job: type_Terminal_job) => type_Terminal_commandResult | Promise<type_Terminal_commandResult>;
    /** Only for a command that goes on. */
    cancel?: () => void;
};

/** Scalars and lists as JavaScript writes them, such as "1,2,3", and structures as JSON. */
const formatValue = (value: unknown) => {
    const elements = Array.isArray(value) ? value : [value];
    const hasStructure = elements.some((element) => typeof element === "object" && element !== null);
    return hasStructure ? stringifyChannelData(value, { nonFinite: "null" }) : `${value}`;
};

/**
 * The shell of the Terminal: it takes the keys, executes the commands one after the other and completes file names. <br>
 *
 * Keys that arrive while a command waits for its answer are kept until the prompt is back.
 */
export class TerminalCommands {
    private readonly _terminal: Terminal;
    private readonly _files: TerminalFiles;
    private readonly _lineEditor: TerminalLineEditor;

    private _job: type_Terminal_job | undefined = undefined;
    private readonly _waitingInputs: (() => void)[] = [];
    /** tcamonitor or bc */
    private _ongoingCommand: type_Terminal_command | undefined = undefined;

    constructor(terminal: Terminal, files: TerminalFiles) {
        this._terminal = terminal;
        this._files = files;
        this._lineEditor = new TerminalLineEditor(terminal.getTerminal(), this.getPrompt);
    }

    // ------------------------------- input ------------------------------------

    handleKey = (key: string) => {
        if (key === "\x03" || key === "\x04") {
            // Ctrl-c or Ctrl-d
            this._lineEditor.dropLine();
            this.cancel();
            this.showPrompt();
            return;
        }
        this.whenFree(() => {
            if (key.startsWith("\r")) {
                this.execute(this._lineEditor.takeLine());
            } else if (key === "\t") {
                this.completeFileName();
            } else {
                this._lineEditor.handleKey(key);
            }
        });
    };

    /** Execute a line that was not typed, instead of the present input. */
    executeLine = (line: string) => {
        this.whenFree(() => {
            this._lineEditor.dropLine();
            this.stopOngoingCommand();
            this._lineEditor.addHistory(line);
            this.write("\r\n");
            this.execute(line);
        });
    };

    /**
     * Stop everything that is in work, without a new prompt.
     *
     * @returns whether there was anything
     */
    cancel = (): boolean => {
        const wasActive = this._job !== undefined || this._ongoingCommand !== undefined;
        this._waitingInputs.length = 0;
        if (this._job !== undefined) {
            this._job.cancelled = true;
            this._job = undefined;
        }
        this.stopOngoingCommand();
        return wasActive;
    };

    private whenFree = (input: () => void) => {
        if (this._job === undefined) {
            input();
        } else {
            this._waitingInputs.push(input);
        }
    };

    private startJob = async (work: (job: type_Terminal_job) => Promise<void>) => {
        const job: type_Terminal_job = {
            cancelled: false,
            print: (text: string) => {
                if (!job.cancelled) {
                    this.write(text);
                }
            },
        };
        this._job = job;
        try {
            await work(job);
        } catch (e) {
            Log.error(e);
            if (!job.cancelled) {
                this.showPrompt();
            }
        }
        if (job.cancelled) {
            return;
        }
        this._job = undefined;
        while (this._job === undefined && this._waitingInputs.length > 0) {
            this._waitingInputs.shift()?.();
        }
    };

    private stopOngoingCommand = () => {
        const command = this._ongoingCommand;
        this._ongoingCommand = undefined;
        command?.cancel?.();
    };

    // ------------------------------- screen ------------------------------------

    private write = (text: string) => {
        this._terminal.getTerminal().write(text);
    };

    private getPrompt = () => {
        return this._ongoingCommand === this.bc ? "bc >> " : "TDM Terminal $ ";
    };

    /** Write the prompt, and the input line if there is one, below the last output. */
    showPrompt = () => {
        if (this._ongoingCommand !== this.bc) {
            this.write("\r\n");
        }
        this._lineEditor.startInNewRow();
        this._lineEditor.draw();
    };

    // ------------------------------ execute ------------------------------------

    private execute = (line: string) => {
        void this.startJob(async (job) => {
            if (this._ongoingCommand === this.bc) {
                this.calculate(line);
                this.showPrompt();
                return;
            }

            const trimmedLine = line.trim();
            const name = trimmedLine.split(/\s+/)[0];
            const argument = trimmedLine.slice(name.length).trim();
            if (name === "") {
                this.showPrompt();
                return;
            }

            const command = this.findCommand(name, argument);
            if (command === undefined) {
                job.print(`Unknown command ${line}`);
                Log.error("Unknown command", line);
                this.showPrompt();
                return;
            }

            this.stopOngoingCommand();
            const result = await command.execute(argument, job);
            if (job.cancelled) {
                return;
            }
            if (result === "syntax error") {
                job.print(`Syntax error for command ${line}`);
            } else if (result === "goes on") {
                this._ongoingCommand = command;
            }
            if (this._ongoingCommand !== this.tcamonitor) {
                this.showPrompt();
            }
        });
    };

    private findCommand = (name: string, argument: string) => {
        const command = this._commands.get(name);
        const mainProcessMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode();
        if (command === undefined
            || (argument !== "" && !command.takesArgument)
            || (command.desktopOnly && mainProcessMode !== "desktop")) {
            return undefined;
        }
        return command;
    };

    // ------------------------------ file commands ------------------------------

    private pwd: type_Terminal_command = {
        desktopOnly: true,
        execute: (_argument, job) => {
            job.print(this._files.getCurrentDir());
        },
    };

    private cd: type_Terminal_command = {
        desktopOnly: true,
        takesArgument: true,
        execute: async (argument, job) => {
            const newDir = this._files.resolve(argument === "" ? await this._files.getHomeDir() : argument);
            if (job.cancelled) {
                return;
            }
            const isDirectory = await this._files.isDirectory(newDir);
            if (isDirectory && !job.cancelled) {
                this._files.setCurrentDir(newDir);
            }
        },
    };

    private ls: type_Terminal_command = {
        desktopOnly: true,
        takesArgument: true,
        execute: (argument, job) => this._files.list(this._files.resolve(argument), false, job),
    };

    private l: type_Terminal_command = {
        desktopOnly: true,
        takesArgument: true,
        execute: (argument, job) => this._files.list(this._files.resolve(argument), true, job),
    };

    // todo: macros as options: "-m SYS=RING:,..."
    private open: type_Terminal_command = {
        desktopOnly: true,
        takesArgument: true,
        execute: (argument) => {
            if (argument !== "") {
                this.openTdlFile(argument);
            }
        },
    };

    openTdlFile = (tdlFileName: string) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
            tdlFileNames: [tdlFileName],
            mode: "operating",
            editable: false,
            macros: [],
            currentTdlFolder: this._files.getCurrentDir(),
            windowId: displayWindowClient.getWindowId(),
        });
    };

    private edit: type_Terminal_command = {
        takesArgument: true,
        execute: (argument): type_Terminal_commandResult => {
            if (argument === "") {
                return "syntax error";
            }
            g_widgets1.getUtilityWindows().openTextEditorWindow({
                displayWindowId: g_widgets1.getRoot().getDisplayWindowClient().getWindowId(),
                widgetKey: this._terminal.getWidgetKey(),
                fileName: this._files.resolve(argument),
                manualOpen: false, // no dialog to choose a file
                openNewWindow: true,
                fileContent: "",
            });
        },
    };

    // ----------------------------- channel commands -----------------------------

    private tcaget: type_Terminal_command = {
        takesArgument: true,
        execute: async (argument, job): Promise<type_Terminal_commandResult> => {
            const channelName = argument.split(/\s+/)[0];
            if (channelName === "") {
                return "syntax error";
            }
            const value = await g_widgets1.getChannelsManager().readChannel(channelName, this._terminal.getWidgetKey());
            job.print(value === undefined ? `Get failed for ${channelName}` : `${channelName}     ${formatValue(value)}`);
        },
    };

    private tcaput: type_Terminal_command = {
        takesArgument: true,
        execute: async (argument, job): Promise<type_Terminal_commandResult> => {
            // the blanks inside the value belong to it, a state can have such a label
            const [, channelName, value] = /^(\S+)\s+(.+)$/s.exec(argument) ?? [];
            if (channelName === undefined) {
                return "syntax error";
            }
            const readback = await g_widgets1.getChannelsManager().writeAndReadChannel(
                channelName, value, this._terminal.getWidgetKey(), () => job.cancelled);
            job.print(readback === undefined ? `Put or readback failed for ${channelName}` : `${channelName}     ${formatValue(readback)}`);
        },
    };

    private tcamonitor: type_Terminal_command = {
        takesArgument: true,
        execute: (argument) => {
            const channelName = argument.split(/\s+/)[0];
            if (channelName === "" || !g_widgets1.getChannelsManager().connectChannel(channelName, this._terminal.getWidgetKey())) {
                return "syntax error";
            }
            this._terminal.getChannelNamesLevel0().push(channelName);
            // a PV that is already connected for another widget sends nothing until it changes
            this.printValue(channelName);
            return "goes on";
        },
        cancel: () => {
            g_widgets1.getChannelsManager().destroyWidgetChannels(this._terminal.getWidgetKey());
            this._terminal.getChannelNamesLevel0().length = 0;
        },
    };

    /** The channel that tcamonitor shows, if it is one of these. */
    private findMonitoredName = (channelNames: string[]): string | undefined => {
        const channelName = this._terminal.getChannelNamesLevel0()[0];
        const isMonitored = this._ongoingCommand === this.tcamonitor
            && channelNames.includes(g_widgets1.getChannelsManager().keyFor(channelName) ?? "");
        return isMonitored ? channelName : undefined;
    };

    /** Print the new value of the channel that tcamonitor shows. Called for each sample, while the channel holds it. */
    printNewData = (channelNames: string[]) => {
        const channelName = this.findMonitoredName(channelNames);
        if (channelName !== undefined) {
            this.printValue(channelName);
        }
    };

    printMissingSamples = (name: string) => {
        const channelName = this.findMonitoredName([name]);
        if (channelName !== undefined) {
            this.write(`${channelName}  some values are missing here\r\n`);
            this._lineEditor.startInNewRow();
        }
    };

    private printValue = (channelName: string) => {
        const channels = g_widgets1.getChannelsManager();
        const value = channels.getWidgetValue(channelName);
        if (value !== undefined) {
            const severity = ChannelSeverity[channels.getWidgetSeverity(channelName)];
            this.write(`${channelName}  ${channels.getTimeStamp(channelName)?.toString()}   ${value}  ${severity}\r\n`);
            this._lineEditor.startInNewRow();
        }
    };

    /** The channel that tcamonitor shows is disconnected. */
    printDisconnected = () => {
        if (this._ongoingCommand === this.tcamonitor) {
            this.write(`${this._terminal.getChannelNamesLevel0()[0]}  ${ChannelSeverity[ChannelSeverity.NOT_CONNECTED]}\r\n`);
            this._lineEditor.startInNewRow();
        }
    };

    // ------------------------------- other commands -------------------------------

    // todo: more
    private help: type_Terminal_command = {
        execute: (_argument, job) => {
            job.print("this is the help (todo)");
        },
    };

    private clear: type_Terminal_command = {
        execute: () => {
            this._terminal.getTerminal().clear();
        },
    };

    private bossisaway: type_Terminal_command = {
        execute: () => {
            this._terminal.setMineSweeperVisible(true);
        },
    };

    private bc: type_Terminal_command = {
        execute: (_argument, job) => {
            job.print([
                "-------------------------------------------",
                "  This is a bc-like calculator, which can ",
                "  do simple calculations.",
                "  Type Ctrl-d to quit.",
                "-------------------------------------------",
                "",
                "",
            ].join("\r\n"));
            return "goes on";
        },
    };

    /** An input line of bc. todo: only the syntax is checked, the result is always empty */
    private calculate = (line: string) => {
        const hasSyntaxError = line.split(";").some((expression) => {
            const sides = expression.split("=");
            return sides.length > 2 || (sides.length === 2 && sides[0].trim().includes(" "));
        });
        this.write(hasSyntaxError ? "Error: Syntax error\r\n" : "\r\n");
    };

    private readonly _commands = new Map<string, type_Terminal_command>([
        ["pwd", this.pwd],
        ["cd", this.cd],
        ["ls", this.ls],
        ["l", this.l],
        ["open", this.open],
        ["edit", this.edit],
        ["tcaget", this.tcaget],
        ["tcaput", this.tcaput],
        ["tcamonitor", this.tcamonitor],
        ["help", this.help],
        ["clear", this.clear],
        ["bossisaway", this.bossisaway],
        ["bc", this.bc],
    ]);

    // ------------------------------- completion -------------------------------

    /**
     * TAB: complete the file name at the end of the input line as far as it is clear, and show what fits.
     * Without the beginning of a name, show the content of the folder.
     */
    private completeFileName = () => {
        const fileName = /^(?:ls|cd|l|open|edit) +(.*)$/.exec(this._lineEditor.getLine())?.[1];
        const mainProcessMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode();
        if (fileName === undefined || this._ongoingCommand === this.bc || mainProcessMode !== "desktop") {
            return;
        }

        void this.startJob(async (job) => {
            const { folder: typedFolder, name: beginning } = this._files.splitName(fileName);
            const folder = this._files.resolve(typedFolder);

            if (beginning.trim() === "") {
                this._lineEditor.leaveLine();
                await this._files.list(folder, false, job);
                if (!job.cancelled) {
                    this.showPrompt();
                }
                return;
            }

            const names = (await this._files.readDir(folder) ?? []).filter((name) => name.startsWith(beginning));
            if (job.cancelled || names.length === 0) {
                return;
            }

            if (names.length === 1) {
                const isDirectory = await this._files.isDirectory(joinFilePath(folder, names[0]));
                if (!job.cancelled && isDirectory !== undefined) {
                    this._lineEditor.append(names[0].slice(beginning.length) + (isDirectory ? "/" : " "));
                    this._lineEditor.draw();
                }
                return;
            }

            this._lineEditor.leaveLine();
            await this._files.printMatches(folder, names, job);
            if (!job.cancelled) {
                let commonLength = beginning.length;
                while (commonLength < names[0].length && names.every((name) => name[commonLength] === names[0][commonLength])) {
                    commonLength++;
                }
                this._lineEditor.append(names[0].slice(beginning.length, commonLength));
                this.showPrompt();
            }
        });
    };
}
