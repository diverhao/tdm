import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { TerminalSidebar } from "./TerminalSidebar";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import type * as xterm from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import { lazyXterm } from "../../lazy/lazyLibraries";
import { TerminalCommands } from "./TerminalCommands";
import { TerminalFiles } from "./TerminalFiles";
import { TerminalIos } from "./TerminalIos";
import { TerminalMineSweeper } from "./TerminalMineSweeper";
import { defaultTerminalTdl, type_Terminal_tdl } from "../../../common/types/type_widget_tdl";

/**
 * The dispose() of xterm forgets the part that watches the resolution of the screen. Its listeners would stay on the
 * window for ever.
 */
const disposeScreenMonitor = (terminal: xterm.Terminal) => {
    const { _core: core } = terminal as { _core?: { _coreBrowserService?: { _screenDprMonitor?: xterm.IDisposable } } };
    core?._coreBrowserService?._screenDprMonitor?.dispose();
};

export class Terminal extends BaseWidget {

    private readonly _terminal: xterm.Terminal;
    private readonly _fitAddon: FitAddon;

    private readonly _ios = new TerminalIos();
    private readonly _files: TerminalFiles;
    private readonly _commands: TerminalCommands;
    private readonly _mineSweeper: TerminalMineSweeper;
    /** Defined while the widget is on the screen. */
    setMineSweeperVisible: (visible: boolean) => void = () => { };

    /** the element in which the terminal was opened last */
    oldRef: HTMLDivElement | null = null;
    bannerArray: string[] = [
        ``,
        `-------------- Welcome to use TDM terminal ------------------`,
        `  This terminal provides basic functionality to interact`,
        `  with TDM and EPICS channels.`,
        `  Type "help" for more info`,
        `-------------------------------------------------------------`,
        ``,
    ];

    constructor(widgetTdl: type_Terminal_tdl) {
        // the PV of a tcamonitor that ran when the display was saved or duplicated does not belong to this terminal
        super({ ...widgetTdl, channelNames: [] });
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._sidebar = new TerminalSidebar(this);

        const { Terminal: XtermTerminal, FitAddon: XtermFitAddon } = lazyXterm();
        this._terminal = new XtermTerminal({
            cursorBlink: true,
            // for OSC 8 hyperlinks
            linkHandler: {
                activate: this.openLink,
                allowNonHttpProtocols: true,
            },
        });
        this._fitAddon = new XtermFitAddon();
        this._terminal.loadAddon(this._fitAddon);

        this._files = new TerminalFiles(this);
        this._commands = new TerminalCommands(this, this._files);
        this._mineSweeper = new TerminalMineSweeper(this);
        this._terminal.onKey(({ key }) => {
            // the terminal keeps the keyboard focus when editing begins, but no command may write to a PV then
            if (!g_widgets1.isEditing()) {
                this._commands.handleKey(key);
            }
        });

        // the size of the widget can be a percentage of the window, and the window gets its new width
        // only after the display has been switched between editing and operating mode
        const handleResize = () => this._fitAddon.fit();
        window.addEventListener("resize", handleResize);

        this.addCleanup(() => {
            window.removeEventListener("resize", handleResize);
            this._commands.cancel();
            this._ios.rejectAllIos();
            this._terminal.dispose();
            disposeScreenMonitor(this._terminal);
        });
    }

    // ------------------------------ terminal ---------------------------------

    getTerminal = () => {
        return this._terminal;
    };

    getIos = () => {
        return this._ios;
    };

    /** The links in the listings start with [dir] or [tdl]. */
    private openLink = (_event: MouseEvent, link: string) => {
        if (link.startsWith("[tdl]")) {
            this._commands.openTdlFile(link.replace("[tdl]", ""));
        } else {
            this._commands.executeLine(`cd ${link.replace(/^\[dir\]/, "")}`);
        }
    };

    // context menu "Copy", not implemented
    copyText = () => { };

    // context menu "Paste", not implemented
    pasteText = () => { };

    mapDbrDataWitNewData = (channelNames: string[]) => {
        this._commands.printNewData(channelNames);
    };

    /** Called before a sample if some are missing before it. */
    mapMissingSamples = (channelName: string) => {
        this._commands.printMissingSamples(channelName);
    };

    handleChannelDisconnected() {
        this._commands.printDisconnected();
    }

    // ------------------------------ elements ---------------------------------

    // Body + sidebar
    _ElementRaw = () => {
        void this._files.initCurrentDir();

        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <>
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this._sidebar?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    // Text area and resizers
    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={this.getElementBodyRawStyle()}>
                <this._ElementArea></this._ElementArea>
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
        const [mineSweeperVisible, setMineSweeperVisible] = React.useState(false);
        this.setMineSweeperVisible = setMineSweeperVisible;
        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: "hidden",
                    whiteSpace: this.getAllText().wrapWord ? "normal" : "pre",
                    justifyContent: this.getAllText().horizontalAlign,
                    alignItems: this.getAllText().verticalAlign,
                    fontFamily: this.getAllStyle().fontFamily,
                    fontSize: this.getAllStyle().fontSize,
                    fontStyle: this.getAllStyle().fontStyle,
                    fontWeight: this.getAllStyle().fontWeight,
                    outline: this._getElementAreaRawOutlineStyle(),
                    color: this.getAllStyle()["color"],
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementTerminal></this._ElementTerminal>
                {mineSweeperVisible ? <this._mineSweeper._Element /> : null}
            </div>
        );
    };

    _ElementTerminal = () => {
        const terminalRef = React.useRef<HTMLDivElement>(null);
        this.getTerminal().options.fontFamily = this.getAllStyle()["fontFamily"];
        this.getTerminal().options.fontSize = this.getAllStyle()["fontSize"];

        React.useEffect(() => {
            if (this.oldRef !== terminalRef.current && terminalRef.current !== null) {
                this.oldRef = terminalRef.current;
                const element = this.getTerminal().element;
                if (element !== undefined) {
                    // the widget is drawn at another place after it was selected, xterm can be opened only once
                    terminalRef.current.appendChild(element);
                    return;
                }
                this.getTerminal().open(terminalRef.current);
                this._fitAddon.fit();

                this.getTerminal().write(this.bannerArray.join("\r\n"));
                this._commands.showPrompt();
            }
        });

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    position: "relative",
                }}
            >
                <div
                    id="terminal"
                    ref={terminalRef}
                    style={{
                        backgroundColor: "black",
                        width: "100%",
                        height: "100%",
                        paddingLeft: 10,
                        paddingRight: 10,
                    }}
                ></div>
                <div
                    style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: g_widgets1.isEditing() === true ? "100%" : 0,
                        height: g_widgets1.isEditing() === true ? "100%" : 0,
                        backgroundColor: "rgba(255, 0,0, 0)",
                    }}
                ></div>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // -------------------------- tdl -------------------------------

    getTdlCopy(newKey: boolean = true): Record<string, any> {
        // without the PV of a running tcamonitor
        return { ...super.getTdlCopy(newKey), channelNames: [] };
    }

    static generateDefaultTdl = (): type_Terminal_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultTerminalTdl.type);
        return structuredClone({
            ...defaultTerminalTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Terminal.generateDefaultTdl;

    // static method for generating TDL for utility window, which has no options
    static generateWidgetTdl = (_utilityOptions: Record<string, any>): type_Terminal_tdl => {
        return this.generateDefaultTdl();
    };

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new TerminalSidebar(this);
        }
    }

    // ------------------------- life cycle -------------------------

    jobsAsOperatingModeBegins() {
        void this._files.initCurrentDir();
        this._fitAddon.fit();
    }

    jobsAsEditingModeBegins() {
        // nor may a command that is still waiting
        if (this._commands.cancel()) {
            this._commands.showPrompt();
        }
        void this._files.initCurrentDir();
        this._fitAddon.fit();
        this.getChannelNamesLevel0().length = 0;
    }
}
