import * as GlobalMethods from "../../../common/GlobalMethods";
import { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { EmbeddedDisplaySidebar } from "./EmbeddedDisplaySidebar";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { getCurrentTdlFolder } from "../BaseWidget/currentTdlFolder";
import { EmbeddedDisplayRule } from "./EmbeddedDisplayRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { Log } from "../../../common/Log";
import { defaultEmbeddedDisplayTdl, type_base_widget_tdl, type_EmbeddedDisplay_display_tdl, type_EmbeddedDisplay_tdl } from "../../../common/types/type_widget_tdl";
import { Macros } from "../../../common/Macros";
import { toFileAddress } from "../../../common/filePath";
import { Group } from "../Group/Group";
import { Repeater } from "../Repeater/Repeater";
import { renewWidgetKeys } from "../renewWidgetKeys";
import { setWidgetsHidden } from "../setWidgetsHidden";
import { normalizeWidgetTdl } from "../WidgetTdl";

/** Far more than any real display needs, but it ends a chain of files that embed each other. */
const maxEmbeddedDepth = 20;

/** With other macros each time, a file that embeds itself twice would load a million files until the last level. */
const maxFileRepetitions = 5;

/** Where the widgets of a file are put: at the place of the EmbeddedDisplay, and scaled if the file is fitted into it. */
type type_contentPlace = { left: number; top: number; scalingFactor: number };

const scaledProperties = ["width", "height", "fontSize"];

/** The converter of .bob files hides an embedded display with a rule that moves it to -100000, which can be scaled. */
const outOfSight = -5000;

export class EmbeddedDisplay extends BaseWidget {

    _rules: BaseWidgetRules;

    private _displays: type_EmbeddedDisplay_display_tdl[];
    // they have no effect, but saving the display must not drop them
    private readonly _transformInFile: string;
    private readonly _backgroundRulesInFile: type_EmbeddedDisplay_tdl["rules"];
    private _fullTdlFileName: string = "";
    // the macros that the present file was loaded with
    private _loadedMacros: Macros = new Macros([]);

    // the widgets of the present file; their original styles are only read when a rule moves this widget
    private _content: {
        place: type_contentPlace;
        canvasStyle: Record<string, any>;
        originalStyles: Map<BaseWidget, Record<string, number>> | undefined;
    } | undefined = undefined;

    private _childWidgetKeys: string[] = [];
    private _selectedTab = 0;
    private _loadingText = "";
    private _loadingTextTimer: number | undefined = undefined;
    // unique in the window, so a reply for an earlier widget with the same key does not fit either
    private static _lastRequestNumber = 0;
    // the reply that this widget waits for, any other reply is outdated
    private _requestNumber = 0;
    private _isWaitingForFile = false;
    // the tab whose widgets are shown while this widget waits
    private _tabBeforeRequest = 0;
    private _hasFailed = false;
    // the first tab and the tab of a rule are loaded without a click of the user
    private _requestIsAutomatic = false;

    constructor(widgetTdl: type_EmbeddedDisplay_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        // the content cannot be turned, so the frame is not turned either
        this._transformInFile = this.getStyle().transform;
        this.getStyle().transform = "rotate(0deg)";
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._displays = structuredClone(widgetTdl.displays);

        // A legacy background rule must not add a sidebar row or subscribe to its PVs.
        const isBackgroundRule = (rule: type_EmbeddedDisplay_tdl["rules"][number]) => rule.propertyName === "Background Color";
        this._backgroundRulesInFile = widgetTdl.rules.filter(isBackgroundRule);
        const rules = widgetTdl.rules.filter(rule => !isBackgroundRule(rule));
        this._rules = new BaseWidgetRules(this, { ...widgetTdl, rules }, EmbeddedDisplayRule);
        this.addCleanup(this.clearLoadingTextTimer);
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        // before the browser shows the frame at its new place
        React.useLayoutEffect(this.moveContent);
        React.useLayoutEffect(this.selectTabOfRules);
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        const bodyStyle = this.getElementBodyRawStyle();
        // Even rotate(0deg) traps the progress label behind the widgets of the previous file.
        if (this._isWaitingForFile && this._loadingText !== "") {
            bodyStyle.transform = "none";
        }
        // Only the loaded content supplies a background. Keep the widget's saved color untouched.
        const childColor = this.getDisplay(this.getSelectedTab())?.isWebpage
            ? "rgba(255,255,255,1)" : this._content?.canvasStyle.backgroundColor;
        bodyStyle.backgroundColor = g_widgets1.isEditing() || this.getAllText().transparent
            ? "transparent" : childColor ?? "transparent";

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={bodyStyle}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementArea = (): React.JSX.Element => {
        const whiteSpace = this.getText().wrapWord ? "normal" : "pre";
        const justifyContent = this.getText().horizontalAlign;
        const alignItems = this.getText().verticalAlign;
        const outline = this._getElementAreaRawOutlineStyle();

        return (
            <div
                style={{
                    display: "inline-flex",
                    position: "relative",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: "visible",
                    whiteSpace: whiteSpace,
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    outline: outline,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >

                <this._ElementTabs></this._ElementTabs>
                {this._isWaitingForFile && this._loadingText !== "" ?
                    <span role="status" style={{ position: "relative", zIndex: 1, pointerEvents: "none", backgroundColor: "white", color: "black" }}>
                        {this._loadingText}
                    </span> : this.getLoadingText()}
                <this._ElementWebpage />
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    _ElementWebpage = () => {
        const selectedDisplay = this.getDisplay(this.getSelectedTab());
        if (selectedDisplay === undefined) {
            return null;
        }

        if (g_widgets1.isEditing() === true) {
            return null;
        }

        if (selectedDisplay.isWebpage === false) {
            return null;
        }

        const link = BaseWidget.expandChannelName(selectedDisplay.tdlFileName, this.getAllMacros());
        // Preserve web URLs (including a leading //). A desktop file selected in the sidebar is a path. A "#" or "?" is a
        // part of its name if the name ends like one of a file, otherwise a section or a query follows, as in a.html#top.
        const local = !link.startsWith("//") && g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode() === "desktop"
            && (!/[#?]/.test(link) || (/\.(x?html?|pdf|svg|png|jpe?g|gif|txt)$/i.test(link) && !/\.(x?html?|pdf|svg|png|jpe?g|gif|txt)[#?].*[/=]/i.test(link)));
        return (
            <iframe
                src={local ? toFileAddress(link) : link}
                id="embedded-display"
                width="100%"
                height="100%"
                style={{
                    border: "none",
                }}
            ></iframe>
        )
    };

    _ElementTabs = () => {

        const displays = this.getDisplays();
        const text = this.getText();
        const macros = this.getAllMacros();
        // the widgets of the old tab can still be operated until the file of the new one arrives
        const shownTab = this._isWaitingForFile && this._content !== undefined ? this._tabBeforeRequest : this.getSelectedTab();

        if (displays.length <= 1) {
            return null;
        }

        if (this.getText()["showTab"] === false) {
            return null;
        }

        const scale = this.getOuterScale();
        const horizontal = text.tabPosition === "top" || text.tabPosition === "bottom";
        const width = horizontal ? "100%" : text.tabWidth * scale;
        const height = horizontal ? text.tabHeight * scale : "100%";
        const left = this.calcTabsLeft(scale);
        const top = this.calcTabsTop(scale);
        const flexDirection = horizontal ? "row" : "column";

        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: flexDirection,
                    justifyContent: "flex-start",
                    alignItems: "center",
                    width: width,
                    height: height,
                    position: "absolute",
                    left: left,
                    top: top,
                }}
            >
                {displays.map((display: type_EmbeddedDisplay_display_tdl, index: number) => {
                    const key = `${display.name}-${index}-${display.tdlFileName}`;

                    const justifyContent = this.getText()["horizontalAlign"];
                    const width = horizontal ? text.tabWidth * scale : "100%";
                    const height = text.tabHeight * scale;
                    const backgroundColor = shownTab === index ? this.getText()["tabSelectedColor"] : this.getText()["tabDefaultColor"];
                    const fontWeight = shownTab === index ? "bold" : "normal";

                    return (
                        <div
                            key={key}
                            style={{
                                display: "inline-flex",
                                justifyContent: justifyContent,
                                alignItems: "center",
                                width: width,
                                height: height,
                                backgroundColor: backgroundColor,
                                fontWeight: fontWeight,
                                overflow: "hidden",
                                whiteSpace: "nowrap",
                                padding: 4 * scale,
                                borderRadius: 4 * scale,
                                margin: 3 * scale,
                            }}
                            onMouseDown={(event) => {
                                event.preventDefault();
                                if (event.button === 0) {
                                    // a click on the tab whose file could not be loaded tries it again
                                    this.selectTab(index, this._hasFailed, true);
                                }
                            }}
                        >
                            {macros.apply(display.name)}
                        </div>
                    );
                })}
            </div>
        );
    };

    _useMemoedElement(): boolean {
        if (this.isSelected()) {
            return false;
        } else {
            return g_widgets1.getForceUpdateWidgets().has(this.getWidgetKey()) ? false : true;
        }
    }

    // -------------------- tabs ----------------

    calcTabsLeft = (scale = this.getOuterScale()) => {
        switch (this.getText()["tabPosition"]) {
            case "top":
                return 0;
            case "left":
                return -(this.getText()["tabWidth"] + 8) * scale - this.getStyle()["borderWidth"];
            case "bottom":
                return 0;
            case "right":
                return this.getShownPlace()["width"] + 8 * scale + this.getStyle()["borderWidth"];
            default:
                Log.error("Error in tab calculation");
        }
    };

    calcTabsTop = (scale = this.getOuterScale()) => {
        switch (this.getText()["tabPosition"]) {
            case "top":
                return -(this.getText()["tabHeight"] + 8) * scale - this.getStyle()["borderWidth"];
            case "left":
                return 0;
            case "bottom":
                return this.getShownPlace()["height"] + 8 * scale + this.getStyle()["borderWidth"];
            case "right":
                return 0;
            default:
                Log.error("Error in tab calculation");
        }
    };

    /**
     * Show another tab in operating mode.
     *
     * A web page is shown at once. A display file is read by the main process, the reply arrives in
     * loadDisplayFromTdl(). The widgets of the old tab stay until then, to avoid a flash, and so does its bold name.
     */
    selectTab = (index: number, forceSelect: boolean = false, clicked: boolean = false) => {
        if (g_widgets1.isEditing()) {
            return;
        }

        if (this.getDisplays().length < 1) {
            this.setLoadingText("");
            this.setSelectedTab(0);
            return;
        }

        // A click cannot override an active selector. Starting the request would reload the current
        // file when the rule runs again, losing any edits and nested tab selections.
        const { selectedTab } = this.getRulesText();
        if (clicked && selectedTab !== undefined && selectedTab !== index) {
            return;
        }
        if (index === this.getSelectedTab() && forceSelect === false) {
            return;
        }

        const newDisplay = this.getDisplay(index);
        if (newDisplay === undefined) {
            return;
        }

        if (!this._isWaitingForFile) {
            this._tabBeforeRequest = this.getSelectedTab();
        }
        this.setSelectedTab(index);
        this._hasFailed = false;
        // also for a web page: a reply for the old tab may still be on its way
        this._requestNumber = ++EmbeddedDisplay._lastRequestNumber;
        this._requestIsAutomatic = !clicked;
        this._isWaitingForFile = newDisplay.isWebpage !== true;

        if (newDisplay.isWebpage === true) {
            this.setLoadingText("");
            this.removeChildWidgets();
            this.setFullTdlFileName("");
        } else {
            this.scheduleLoadingText(`Loading ${newDisplay.tdlFileName}`);
            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
            displayWindowClient.getIpcManager().sendFromRendererProcess("read-embedded-display-tdl", {
                displayWindowId: displayWindowClient.getWindowId(),
                widgetKey: this.getWidgetKey(),
                requestNumber: this._requestNumber,
                // the macros come back in the reply and are given to every widget of the file
                ...this.resolveDisplayFile(newDisplay),
            });
        }
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    };

    /**
     * Open the tab that the rules want. This is called after the widget was drawn, when all rules were evaluated: the
     * last one wins, and a tab that is open already is not loaded again.
     */
    private selectTabOfRules = () => {
        const { selectedTab } = this.getRulesText();
        if (selectedTab !== undefined) {
            this.selectTab(selectedTab);
        }
    };

    /**
     * The request for the file or its reply was lost together with the connection to the main process. Without the file
     * the widgets of the old tab would stay.
     */
    handleIpcReconnected = () => {
        if (this._isWaitingForFile) {
            this.selectTab(this.getSelectedTab(), true, !this._requestIsAutomatic);
        }
    };

    /** Open the file of a tab in its own window. */
    openChildTdlFile = (index: number) => {
        const display = this.getDisplay(index);
        if (display === undefined) {
            return;
        }

        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const { tdlFileName, macros, currentTdlFolder } = this.resolveDisplayFile(display);
        displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
            tdlFileNames: [tdlFileName],
            mode: "operating",
            editable: true,
            macros: macros,
            currentTdlFolder: currentTdlFolder,
            windowId: displayWindowClient.getWindowId(),
        });
    }

    /**
     * What is needed to open the file of a tab.
     *
     * The file name is expanded with the macros of this widget. The macros for the file are, by priority:
     * the macros of the tab, then all macros of this widget (user input, Canvas, parent EmbeddedDisplay).
     */
    private resolveDisplayFile = (display: type_EmbeddedDisplay_display_tdl) => {
        const allMacros = this.getAllMacros();

        return {
            tdlFileName: BaseWidget.expandChannelName(display.tdlFileName, allMacros),
            macros: this.resolveDisplayMacros(display, allMacros).getArr(),
            currentTdlFolder: getCurrentTdlFolder(this),
        };
    }

    private resolveDisplayMacros = (display: type_EmbeddedDisplay_display_tdl, allMacros: Macros, defaults?: Macros) => {
        const rows = new Macros(display.macros);
        // Resolve native aliases in the tab first, then fill in parent references. In P = $(P)1 the
        // reference means the parent's P. Merging first would append the suffix twice through an alias.
        // Phoebus tab values already have their local references filled in.
        const displayMacros = allMacros.isFromPhoebus() ? rows.expandValues(allMacros) : new Macros(
            rows.getArr().map(([name, value], index, entries) => {
                if (!value.includes("$")) {
                    return [name, value];
                }
                const others = new Macros(entries.filter((_, other) => other !== index));
                const resolved = allMacros.apply(others.apply(value));
                // Keep unresolved references intact until the file supplies its Canvas defaults.
                if (defaults !== undefined) {
                    return [name, defaults.apply(resolved)];
                }
                return [name, /\$[({]/.test(resolved) ? value : resolved];
            })
        );

        return Macros.fromMacros(displayMacros, allMacros);
    };

    // -------------------- load a display file ----------------

    /**
     * Put the widgets of a file into this widget. It is invoked with the reply of the main process.
     */
    loadDisplayFromTdl = (data: IpcMainProcToDispWin["read-embedded-display-tdl-reply"]) => {
        const { tdl, fullTdlFileName, macros, tdlFileName, requestNumber } = data;

        // another tab was selected, or the editing mode began, after this file was asked for, or it is shown already
        if (requestNumber !== this._requestNumber || !this._isWaitingForFile || g_widgets1.isEditing()) {
            return;
        }
        this._isWaitingForFile = false;

        try {
            if (tdl === undefined || fullTdlFileName === undefined) {
                throw new Error("The file cannot be read.");
            }
            if (typeof tdl["Canvas"]?.style !== "object" || tdl["Canvas"].style === null) {
                throw new Error("The file has no Canvas.");
            }
            if (this.isEndlessLoad(fullTdlFileName, new Macros(macros))) {
                throw new Error("The display embeds itself.");
            }
            this.removeChildWidgets();
            this.setFullTdlFileName(fullTdlFileName);
            this._loadedMacros = new Macros(macros);
            this.createChildWidgets(data, tdl);
            this.setLoadingText("");
        } catch (e) {
            Log.error(`Failed to load ${tdlFileName}`, e);
            this._hasFailed = true;
            // the widgets of another tab must not stay operable under this one
            this.removeChildWidgets();
            this.setFullTdlFileName("");
            this.setLoadingText(`Failed to load ${tdlFileName}`);
        }

        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    }

    /**
     * If loading this file never ends, because the same file with the same macros is already open around this widget.
     *
     * A file may be embedded in itself with other macros, or on a tab that only opens after a click.
     */
    private isEndlessLoad = (fullTdlFileName: string, macros: Macros): boolean => {
        // The first value wins, but it can reference later values of the same name.
        const effectiveMacros = (macros: Macros) => {
            const values = new Map([...macros.getArr()].reverse());
            for (const [name, value] of values) {
                if (value.includes("$")) {
                    values.set(name, macros.apply(`$(${name})`));
                }
            }
            return JSON.stringify([...values].sort());
        };
        const isSameFile = (otherFileName: string, otherMacros: Macros) =>
            this._requestIsAutomatic && otherFileName === fullTdlFileName && effectiveMacros(otherMacros) === effectiveMacros(macros);

        let depth = 1;
        let numRepetitions = 0;
        let parent = g_widgets1.getWidget(this.getEmbeddedDisplayWidgetKey());
        while (parent instanceof EmbeddedDisplay) {
            depth++;
            if (this._requestIsAutomatic && parent.getFullTdlFileName() === fullTdlFileName) {
                numRepetitions++;
            }
            if (depth > maxEmbeddedDepth || numRepetitions >= maxFileRepetitions || isSameFile(parent.getFullTdlFileName(), parent._loadedMacros)) {
                return true;
            }
            parent = g_widgets1.getWidget(parent.getEmbeddedDisplayWidgetKey());
        }

        const windowFileName = g_widgets1.getRoot().getDisplayWindowClient().getTdlFileName();
        return isSameFile(windowFileName, g_widgets1.getCanvasWidget().getAllMacros());
    }

    /**
     * (1) give the widgets of the file new keys, and move and scale them
     *
     * (2) create all of them, without the Canvas, with the macros of this widget and the Canvas macros of the file
     *
     * (3) run their jobsAsOperatingModeBegins(). A Group or Repeater needs its members for that.
     *
     * (4) put them right after this widget in z direction
     *
     * (5) connect their channels
     */
    private createChildWidgets = (data: IpcMainProcToDispWin["read-embedded-display-tdl-reply"], tdl: NonNullable<typeof data.tdl>) => {
        const canvasTdl = tdl["Canvas"];
        const ownMacros = new Macros(canvasTdl.macros ?? []);
        let outerMacros = new Macros(data.macros);
        const display = this.getDisplay(this.getSelectedTab());
        if (display && !canvasTdl.phoebus && !ownMacros.isEmpty()
            && data.macros.slice(0, display.macros.length).some(([, value]) => /\$[({]/.test(value))) {
            // without the mark of a Phoebus display around this widget, the file itself is a TDL
            outerMacros = new Macros(this.resolveDisplayMacros(display, this.getAllMacros(), ownMacros).getArr());
        }
        // as in Canvas.getAllMacros()
        const allMacros = canvasTdl.phoebus === true ? Macros.forPhoebusDisplay(ownMacros, outerMacros) : Macros.fromMacros(outerMacros, ownMacros);

        // (1)
        const place = this.calcContentPlace(canvasTdl.style);
        this._content = { place, canvasStyle: canvasTdl.style, originalStyles: undefined };
        const widgetTdls: Record<string, any>[] = [];
        for (const [key, widgetTdl] of Object.entries<Record<string, any>>(tdl)) {
            // the Canvas of a hand-written file can lack its type
            if (key === "Canvas" || widgetTdl?.type === "Canvas") {
                continue;
            }
            if (typeof widgetTdl?.type === "string") {
                widgetTdls.push(this.placeWidgetTdl(widgetTdl, place));
            } else {
                Log.error("Skip invalid widget", key, "in", data.fullTdlFileName);
            }
        }
        renewWidgetKeys(widgetTdls);

        // (2)
        for (const widgetTdl of widgetTdls) {
            const widget = g_widgets1.createBaseWidget(widgetTdl as type_base_widget_tdl, false);
            // a PvTable or SeqGraph has macros of its own
            widget.setMacros(Macros.fromMacros(allMacros, widget.getMacros()));
            widget.setEmbeddedDisplayWidgetKey(this.getWidgetKey());
            // not the key in the TDL, an ErrorBox may have its own
            this.appendChildWidgetKey(widget.getWidgetKey());
        }

        // (3)
        for (const widgetKey of this.getChildWidgetKeys()) {
            try {
                // a Repeater before it may have taken this widget out as its template
                g_widgets1.getBaseWidget(widgetKey)?.jobsAsOperatingModeBegins();
            } catch (e) {
                Log.error(e);
            }
        }
        if (this.isHidden() || this.isContentOutOfSight()) {
            setWidgetsHidden(this.getChildWidgetKeys(), true);
        }

        // (4) keep the order established by the file and its Repeaters.
        const widgets = g_widgets1.getBaseWidgets();
        const contentKeys = new Set(this.getContentKeys());
        const widgetKeys = [...widgets.keys()].filter(key => contentKeys.has(key));
        const children = widgetKeys.map((key): [string, BaseWidget | undefined] => [key, widgets.get(key)]);
        for (const widgetKey of widgetKeys) {
            widgets.delete(widgetKey);
        }
        const reordered = GlobalMethods.insertToMapAfterKey(widgets, this.getWidgetKey(), children);
        widgets.clear();
        for (const [key, widget] of reordered) {
            widgets.set(key, widget);
        }

        // (5)
        g_widgets1.getChannelsManager().connectAllChannels(widgetKeys);
    }

    /** Move a widget of the file to the place of this widget. The defaults of a missing place or size are moved and scaled, too. */
    private placeWidgetTdl = (originalTdl: Record<string, any>, place: type_contentPlace): Record<string, any> => {
        const { scalingFactor } = place;
        let widgetTdl = originalTdl;
        if (scalingFactor !== 1 || typeof originalTdl.style?.left !== "number" || typeof originalTdl.style?.top !== "number") {
            try {
                widgetTdl = normalizeWidgetTdl(originalTdl as type_base_widget_tdl);
            } catch (e) {
                // an unknown type, it becomes an ErrorBox
                Log.error(e);
            }
        }

        const { top = 0, left = 0, ...style } = widgetTdl.style ?? {};
        for (const name of scaledProperties) {
            if (typeof style[name] === "number") {
                style[name] = style[name] * scalingFactor;
            }
        }
        const result: Record<string, any> = {
            ...widgetTdl,
            style: {
                ...style,
                top: top * scalingFactor + place.top,
                left: left * scalingFactor + place.left,
            },
        };
        if (typeof result["text"]?.gap === "number") {
            // the distance of the rows of a Repeater
            result["text"] = { ...result["text"], gap: result["text"].gap * scalingFactor };
        }
        // the size of a Polyline comes from its points
        for (const name of ["pointsX", "pointsY"]) {
            if (Array.isArray(result[name])) {
                result[name] = result[name].map((value: number) => value * scalingFactor);
            }
        }
        return result;
    }

    /**
     * Remove all child widgets and disconnect TCA channels in them
     */
    removeChildWidgets = () => {
        for (const childWidgetKey of this.getChildWidgetKeys()) {
            g_widgets1.removeBaseWidget(childWidgetKey, false);
        }
        this.clearChildWidgetKeys();
        this._content = undefined;
    }

    // -------------------- place of the content ----------------

    /** A rule in an old file can have an angle, see the constructor. */
    setRulesStyle = ({ transform, ...style }: Record<string, any>) => {
        this._rulesStyle = style;
    }

    /** The place and size that the rules of this widget give it, otherwise the configured ones. */
    private getShownPlace = (): Record<string, any> => {
        return { ...this.getStyle(), ...this.getRulesStyle() };
    }

    // The enclosing file scales this widget's tabs as well as its frame.
    private getOuterScale = () => {
        const key = this.getEmbeddedDisplayWidgetKey();
        const parent = key === "" ? undefined : g_widgets1.getWidget(key);
        return parent instanceof EmbeddedDisplay ? parent._content?.place.scalingFactor ?? 1 : 1;
    };

    private calcContentPlace = (canvasStyle: Record<string, any>): type_contentPlace => {
        const { left, top, width, height } = this.getShownPlace();
        const { width: fileWidth, height: fileHeight } = canvasStyle;
        let scalingFactor = this.getOuterScale();
        if (this.getText()["resize"] === "fit" && typeof fileWidth === "number" && typeof fileHeight === "number" && fileWidth > 0 && fileHeight > 0) {
            // never 0, the sizes in the file are calculated back from the scaled ones
            scalingFactor = Math.max(Math.min(width / fileWidth, height / fileHeight), 1e-6);
        }
        return { left, top, scalingFactor };
    }

    /**
     * Rules can move and resize this widget while the display runs, its content follows. This is called after the
     * widget was drawn, that is when its rules were evaluated.
     *
     * An embedded display in the content does the same for its own content.
     */
    private moveContent = () => {
        if (this._content === undefined) {
            return;
        }
        const oldPlace = this._content.place;
        const place = this.calcContentPlace(this._content.canvasStyle);
        if (place.left === oldPlace.left && place.top === oldPlace.top && place.scalingFactor === oldPlace.scalingFactor) {
            return;
        }
        const wasOutOfSight = this.isContentOutOfSight();
        this._content.place = place;
        this._content.originalStyles ??= this.readOriginalStyles(oldPlace);
        for (const [widget, original] of this._content.originalStyles) {
            const style = widget.getStyle();
            style["left"] = original["left"] * place.scalingFactor + place.left;
            style["top"] = original["top"] * place.scalingFactor + place.top;
            for (const name of scaledProperties) {
                if (typeof style[name] === "number") {
                    style[name] = original[name] * place.scalingFactor;
                }
            }
            g_widgets1.addToForceUpdateWidgets(widget.getWidgetKey());
        }
        if (!this.isHidden() && this.isContentOutOfSight() !== wasOutOfSight) {
            this.showContent(wasOutOfSight);
        }
        g_flushWidgets();
    }

    /** A rule has moved this widget to where nobody sees it, so the keyboard must not reach its content either. */
    private isContentOutOfSight = (): boolean => {
        if (this._content === undefined) {
            return false;
        }
        const { place: { left, top, scalingFactor }, canvasStyle: { width, height } } = this._content;
        // An unfitted file can extend beyond the frame. Only hide it once the entire file is off canvas.
        return left < outOfSight || top < outOfSight
            || (width > 0 && left + width * scalingFactor <= 0)
            || (height > 0 && top + height * scalingFactor <= 0);
    }

    private showContent = (isShown: boolean) => {
        setWidgetsHidden(this.getChildWidgetKeys(), !isShown);
        if (isShown) {
            Group.hideUnselectedItems(this.getChildWidgetKeys());
        }
    }

    /** A rule of a widget in the file has the position and the size in the file. Move and scale them like the widget. */
    placeRulesStyle = (rulesStyle: Record<string, any>): Record<string, any> => {
        if (this._content === undefined) {
            return rulesStyle;
        }
        const { left, top, scalingFactor } = this._content.place;
        const offsets: Record<string, number> = { left, top };
        const result = { ...rulesStyle };
        for (const name of ["left", "top", ...scaledProperties]) {
            if (typeof result[name] === "number") {
                result[name] = result[name] * scalingFactor + (offsets[name] ?? 0);
            }
        }
        return result;
    }

    /** The places and sizes of the present content without the place and the scaling of this widget. */
    private readOriginalStyles = (place: type_contentPlace): Map<BaseWidget, Record<string, number>> => {
        const result = new Map<BaseWidget, Record<string, number>>();
        for (const widgetKey of this.getContentKeys()) {
            const widget = g_widgets1.getBaseWidget(widgetKey);
            if (widget === undefined) {
                continue;
            }
            const style = widget.getStyle();
            const original: Record<string, number> = {
                left: (style["left"] - place.left) / place.scalingFactor,
                top: (style["top"] - place.top) / place.scalingFactor,
            };
            for (const name of scaledProperties) {
                original[name] = style[name] / place.scalingFactor;
            }
            result.set(widget, original);
        }
        return result;
    }

    /** The widgets of the file and the rows of its Repeaters. */
    private getContentKeys = (): string[] => {
        const rowKeys = this.getChildWidgetKeys().flatMap(widgetKey => {
            const widget = g_widgets1.getBaseWidget(widgetKey);
            return widget instanceof Repeater ? widget.getGeneratedWidgetKeys() : [];
        });
        return [...this.getChildWidgetKeys(), ...rowKeys];
    }

    // -------------------- loading text ----------------

    setLoadingText = (newValue: string) => {
        this.clearLoadingTextTimer();
        this._loadingText = newValue;
    };

    scheduleLoadingText = (newValue: string) => {
        this.clearLoadingTextTimer();
        this._loadingText = "";
        this._loadingTextTimer = window.setTimeout(() => {
            this._loadingTextTimer = undefined;
            this._loadingText = newValue;
            g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
            g_flushWidgets();
        }, 1000);
    };

    clearLoadingTextTimer = () => {
        if (this._loadingTextTimer !== undefined) {
            window.clearTimeout(this._loadingTextTimer);
            this._loadingTextTimer = undefined;
        }
    };

    getLoadingText = () => {
        return this._loadingText;
    };

    // -------------------- hide, show and remove ----------------

    hide(flush: boolean) {
        super.hide(false);
        this.showContent(false);
        if (flush === true) {
            g_flushWidgets();
        }
    }

    unhide(flush: boolean) {
        super.unhide(false);
        if (!this.isContentOutOfSight()) {
            this.showContent(true);
        }
        if (flush === true) {
            g_flushWidgets();
        }
    }

    /** callback function when this widget is removed */
    removeThisWidget = () => {
        this.removeChildWidgets();
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_EmbeddedDisplay_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultEmbeddedDisplayTdl.type);
        return structuredClone({
            ...defaultEmbeddedDisplayTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => type_EmbeddedDisplay_tdl = EmbeddedDisplay.generateDefaultTdl;

    // override
    getTdlCopy(newKey: boolean = true) {
        const result = super.getTdlCopy(newKey);
        result["displays"] = structuredClone(this.getDisplays());
        result.style.transform = this._transformInFile;
        result.rules.push(...this._backgroundRulesInFile.map(rule => ({ ...rule })));
        return result;
    }

    // --------------------- getters and setters -------------------------

    getDisplays = () => {
        return this._displays;
    };

    getDisplay = (index: number) => {
        return this.getDisplays()[index];
    };

    getItemNames = () => {
        return this.getDisplays().map((display) => display.name);
    };

    setFullTdlFileName = (newName: string) => {
        this._fullTdlFileName = newName;
    }

    getFullTdlFileName = () => {
        return this._fullTdlFileName;
    }

    getChildWidgetKeys = () => {
        return this._childWidgetKeys;
    }

    clearChildWidgetKeys = () => {
        this._childWidgetKeys = [];
    }

    appendChildWidgetKey = (newWidgetKey: string) => {
        this.getChildWidgetKeys().push(newWidgetKey);
    }

    getSelectedTab = () => {
        return this._selectedTab;
    };

    setSelectedTab = (tabIndex: number) => {
        if (this.getDisplays().length < 1) {
            this._selectedTab = 0;
            return;
        }
        this._selectedTab = Math.min(Math.max(tabIndex, 0), this.getDisplays().length - 1);
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new EmbeddedDisplaySidebar(this);
        }
    };

    /**
     * Select the TDL file from GUI prompt
     * 
     * options: {
     *     displayWindowId: displayWindowId,
     *     widgetKey: this.getMainWidget().getWidgetKey(),
     *     itemIndex: this.getIndex(),
     *     filterType: "tdl",
     * }
     */
    handleSelectAFile = (options: Record<string, any>, fileName: string) => {
        const { itemIndex } = options;
        const display = this.getDisplay(itemIndex);
        if (display === undefined) {
            return;
        }
        if (typeof fileName !== "string") {
            return;
        }

        display["tdlFileName"] = fileName;

        const sidebar = this.getSidebar();
        if (sidebar instanceof EmbeddedDisplaySidebar) {
            sidebar.beingUpdatedItemIndex = itemIndex;
            sidebar.getSidebarEmbeddedDisplayItems()._updateFromWidget(fileName);
        }
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_flushWidgets();
    }

    // -------------------- editing and operating mode ----------------

    /**
     * Remove what operating mode added: the widgets of the file, its color, and the wish for a reply.
     */
    jobsAsEditingModeBegins() {
        this._requestNumber = ++EmbeddedDisplay._lastRequestNumber;
        this._isWaitingForFile = false;
        this.setLoadingText("Embedded Display");
        this.removeChildWidgets();
        this.setFullTdlFileName("");
        super.jobsAsEditingModeBegins();
    }

    jobsAsOperatingModeBegins(): void {
        // without a display it only clears the text of the editing mode
        this.selectTab(0, true);
        super.jobsAsOperatingModeBegins();
    }
}
