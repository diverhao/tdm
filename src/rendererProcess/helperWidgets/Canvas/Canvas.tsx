import * as React from "react";
import { Log } from "../../../common/Log";
import { g_widgets1, getMouseEventClientX, getMouseEventClientY, getScrollLeft, getScrollTop, calcSidebarWidth, getWindowVerticalScrollBarWidth } from "../../global/GlobalVariables";
import { CanvasSidebar } from "./CanvasSidebar";
import { measureWindowFrame } from "./measureWindowFrame";
import { leaveInputField } from "../../global/leaveInputField";
import { g_flushWidgets } from "../Root/Root";
import { rgbaArrayToRgbaStr } from "../../../common/GlobalMethods";
import { rendererWindowState } from "../../windows/DisplayWindow/WindowState";
import { Macros } from "../../../common/Macros";
import { defaultCanvasTdl, type_Canvas_tdl, verifyWidgetTdl } from "../../../common/types/type_widget_tdl";

/** 1 when the display is shown at 100%, also when the preload script does not tell. */
const getZoomFactor = (): number => (window as any).electronAPI?.getZoomFactor?.() ?? 1;

export class Canvas {
    private _widgetKey: string;
    // The width and height are the defined size of the display, which is saved. The window
    // can have another size: it is limited by the screen, and it changes when the user zooms.
    private _style: Record<string, any>;

    // the window at the last resize event
    private _innerWidth = window.innerWidth;
    private _innerHeight = window.innerHeight;
    private _devicePixelRatio = window.devicePixelRatio;
    // the space for the display in the window at the last resize event, undefined before the first one after fitWindow()
    private _windowSpace: { width: number; height: number } | undefined;
    // not undefined while the resize events come from fitWindow() and not from the user
    private _fitTimer: ReturnType<typeof setTimeout> | undefined;
    // not undefined while a resize by the user in editing mode is not in the history yet
    private _resizeTimer: ReturnType<typeof setTimeout> | undefined;

    // the macros of this display, which are saved in the TDL file
    private _macros: Macros;

    private _windowName: string = "";
    private _script: string = "";

    private _sidebar: CanvasSidebar;
    private readonly _bodyRef = React.createRef<HTMLDivElement>();

    private _xGridSize: number;
    private _yGridSize: number;
    private _gridColor: string;
    private _showGrid: boolean;

    private _widgetEdgeSnapSize: number;

    private _isUtilityWindow: boolean;

    /** whether the display comes from a .bob file, see "Phoebus Mark" in type_widget_tdl.ts */
    private readonly _isPhoebus: boolean;

    // why the Canvas in the TDL file is not used, empty if it is valid
    inputTdlVerifyResult: string = "";

    constructor(widgetTdl: Record<string, any>) {
        // throws if there is any error
        const normalizedTdl: type_Canvas_tdl = {
            ...structuredClone(defaultCanvasTdl),
            ...widgetTdl,
            style: {
                ...defaultCanvasTdl.style,
                ...widgetTdl.style,
            },
        };

        verifyWidgetTdl(normalizedTdl);

        // it is the only one and is found by this name, whatever the file says
        this._widgetKey = "Canvas";

        this._style = normalizedTdl.style;
        this._macros = new Macros([]);
        // also the rows of the macro table that have no name yet, otherwise an undo would lose their values
        this._macros.getArr().push(...structuredClone(normalizedTdl.macros));
        this._windowName = widgetTdl.windowName === undefined ? "" : widgetTdl.windowName;

        this._xGridSize = normalizedTdl["xGridSize"];
        this._yGridSize = normalizedTdl["yGridSize"];

        this._widgetEdgeSnapSize = normalizedTdl["widgetEdgeSnapSize"];

        this._script = widgetTdl.script === undefined ? "" : widgetTdl.script;

        this._sidebar = new CanvasSidebar(this);

        this._gridColor = widgetTdl["gridColor"] === undefined ? "rgba(128,128,128,0.15)" : widgetTdl["gridColor"];
        this._showGrid = widgetTdl["showGrid"] === undefined ? false : widgetTdl["showGrid"];
        this._isUtilityWindow = widgetTdl["isUtilityWindow"] === undefined ? false : widgetTdl["isUtilityWindow"];
        this._isPhoebus = normalizedTdl["phoebus"] === true;

        this.startListeners();
    }

    // -------------------- events ------------------------

    startListeners = () => {
        window.addEventListener("resize", this.handleWindowResize);
        window.addEventListener("scroll", this.handleWindowScroll);
    };

    /** Another display takes over the window. */
    dispose = () => {
        window.removeEventListener("resize", this.handleWindowResize);
        window.removeEventListener("scroll", this.handleWindowScroll);
        clearTimeout(this._resizeTimer);
        this._resizeTimer = undefined;
    };

    // select widgets with the mouse:
    // (1) left button down on Canvas
    // (2) move the mouse cursor with button down
    // (3) when the mouse cursor is over the Canvas, show the selection region
    //     when the mouse cursor is over the widget, continue to show the selection region
    private _handleMouseDown = (event: React.MouseEvent) => {
        // hide context menu
        g_widgets1.getRoot().getDisplayWindowClient().getContextMenu().hideElement();

        // do not preventDefault in operating mode, otherwise the input box cannot be blurred
        if (g_widgets1.isEditing()) {
            event.preventDefault();
            leaveInputField();
        }

        // do nothing when we are creating widget
        if (g_widgets1.getRendererWindowStatus() === rendererWindowState.creatingWidget) {
            return;
        }

        // left button = 0
        // middle button = 1
        // right button = 2
        if (event.button === 0) {
            if (g_widgets1.getRendererWindowStatus() === rendererWindowState.editing) {
                // (1) deselect all widgets, including "GroupSelection2", and update sidebar
                // (2) create "mouse selection region" widget
                // (3) change window status to "selecting-widget"
                // (4) flush
                // (1)
                Log.debug("deselect all widgets");
                g_widgets1.deselectAllWidgets(false);
                // (2)
                const widgetTdl = g_widgets1.createMouseSelectionRegionWidgetDefaultTdl(getMouseEventClientX(event), getMouseEventClientY(event));
                g_widgets1.createMouseSelectionRegionWidget(widgetTdl, false);
                // (3)
                g_widgets1.setRendererWindowStatus(rendererWindowState.selectingWidget);
                // (4)
                g_flushWidgets();
            }
        } else if (event.button == 2) {
            if (g_widgets1.isEditing()) {
                // (1) deselect all widgets, update sidebar, and flush
                // (2) tell main process to show context menu

                // (1)
                g_widgets1.deselectAllWidgets(true);
                // (2)
                g_widgets1.getRoot().getDisplayWindowClient().showContextMenu(this.getWidgetKey(), [event.clientX, event.clientY]);
            }
        }
    };

    handleSelectAFile = (_options: Record<string, any>, fileName: string) => {
        this.getSidebar().updateFromWidget(undefined, "select-a-file", fileName);
    };

    getUpdateFromWidget = () => {
        return this._sidebar.updateFromWidget;
    };

    // defined in widget, invoked in sidebar
    updateFromSidebar = (
        event: React.SyntheticEvent | null | undefined,
        propertyName: string,
        propertyValue: number | string | number[] | string[] | Record<string, string> | [string, string][]
    ) => {
        if (event) {
            event.preventDefault();
        }
        switch (propertyName) {
            case "width":
            case "height":
                if (!((propertyValue as number) >= 1) || propertyValue === this.getStyle()[propertyName]) {
                    // the field may contain an invalid number, show the present one again
                    this.updateSidebarSize();
                    return;
                }
                this.getStyle()[propertyName] = propertyValue;
                if (!this.isInBrowser()) {
                    this.fitWindow();
                }
                break;
            case "windowName":
                this.setWindowName(propertyValue as string);
                // update title if the title type is "window-name"
                const root = g_widgets1.getRoot();
                const displayWindowClient = root.getDisplayWindowClient();
                const windowTitleType = displayWindowClient.getWindowTitleType();
                if (windowTitleType === "window-name") {
                    displayWindowClient.updateWindowTitle();
                }
                break;
            case "background-color":
                // Called for each mouse move in the color picker. The picker registers the action when it is done.
                this.getStyle()["backgroundColor"] = rgbaArrayToRgbaStr(propertyValue as number[]);
                g_flushWidgets();
                return;
            default:
                Log.error("Unknown property from sidebar: ", propertyName);
                return;
        }
        const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
        history.registerAction();

        g_flushWidgets();
    };

    // --------------------- window and canvas size ---------------------

    handleWindowResize = (_event: UIEvent) => {
        // in a browser the display does not follow the window
        if (this.isInBrowser()) {
            return;
        }

        this.followWindow();
        this._windowSpace = { width: this._calcWidth(), height: this._calcHeight() };
        this.updateSidebarSize();

        if (g_widgets1.getSelectedWidgetKeys().length === 1) {
            g_widgets1.addToForceUpdateWidgets(g_widgets1.getSelectedWidgetKeys()[0]);
        } else {
            g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        }

        // Canvas is not memorized, always re-render
        g_flushWidgets();
    };

    /** When the user resizes the window, the display takes the new size. */
    private followWindow = () => {
        const { innerWidth, innerHeight, devicePixelRatio } = window;
        const widthChange = innerWidth - this._innerWidth;
        const heightChange = innerHeight - this._innerHeight;
        // Zooming, or moving the window to another screen, changes the inner size without a resize.
        const isZoomed = devicePixelRatio !== this._devicePixelRatio;
        this._innerWidth = innerWidth;
        this._innerHeight = innerHeight;
        this._devicePixelRatio = devicePixelRatio;

        const style = this.getStyle();
        if (this.isUtilityWindow()) {
            // its widgets fill the window
            style.width = this._calcWidth();
            style.height = this._calcHeight();
            return;
        }
        if (isZoomed || this._fitTimer !== undefined) {
            return;
        }
        // In a zoomed window the inner size is not the size of the display, but it changes by the same amount.
        const isAtFullSize = getZoomFactor() === 1;
        if (widthChange !== 0) {
            // the sidebar can be wider than the window
            style.width = Math.max(1, isAtFullSize ? this._calcWidth() : style.width + widthChange);
        }
        if (heightChange !== 0) {
            style.height = Math.max(1, isAtFullSize ? this._calcHeight() : style.height + heightChange);
        }
        if ((widthChange !== 0 || heightChange !== 0) && g_widgets1.isEditing()) {
            this.waitForResizeEnd();
        }
    };

    /** There are many events while the user drags the edge of the window. */
    private waitForResizeEnd = () => {
        clearTimeout(this._resizeTimer);
        this._resizeTimer = setTimeout(() => {
            if (g_widgets1.getRendererWindowStatus() === rendererWindowState.editing) {
                this.registerResize();
            } else {
                // the mouse is drawing, moving or resizing a widget, the undo step would contain an unfinished one
                this.waitForResizeEnd();
            }
        }, 500);
    };

    /**
     * Make one undo step of a resize by the user, if there is one that is not registered yet. This is done when the
     * window keeps its size for a while, and before anything that depends on the history.
     */
    registerResize = () => {
        if (this._resizeTimer !== undefined) {
            clearTimeout(this._resizeTimer);
            this._resizeTimer = undefined;
            g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        }
    };

    /**
     * Size the window for the defined size of the display, plus the sidebar while it is edited.
     *
     * On a small screen the window stays smaller than that. This must not change the display,
     * so the resize events that follow are not taken as a resize by the user. There can be
     * several of them, or none at all.
     */
    fitWindow = () => {
        clearTimeout(this._fitTimer);
        this.waitForFit(5);
        this._windowSpace = undefined;

        const { width, height } = this.getStyle();
        const sidebarWidth = g_widgets1.isEditing() ? calcSidebarWidth() + getWindowVerticalScrollBarWidth() : 0;
        // the outer size does not depend on the zoom, all other sizes do
        const zoom = getZoomFactor();
        const frame = measureWindowFrame(zoom);
        window.resizeTo(Math.round((width + sidebarWidth) * zoom + frame.width), Math.round(height * zoom + frame.height));
    };

    /** Drawing a large display can block the page for longer than the whole wait, it uses up only one of the steps. */
    private waitForFit = (steps: number) => {
        this._fitTimer = steps === 0 ? undefined : setTimeout(() => this.waitForFit(steps - 1), 100);
    };

    private updateSidebarSize = () => {
        this.getUpdateFromWidget()(undefined, "width", this.getStyle().width);
        this.getUpdateFromWidget()(undefined, "height", this.getStyle().height);
    };

    private _calcWidth = () => {
        // window.innerWidth includes the scrollbar width
        if (g_widgets1.getRendererWindowStatus() === rendererWindowState.operating) {
            return window.innerWidth;
        } else {
            return window.innerWidth - calcSidebarWidth() - getWindowVerticalScrollBarWidth();
        }
    };

    private _calcHeight = () => {
        return window.innerHeight;
    };

    /**
     * The drawn size: the background fills the window, also when the window is larger than the display.
     *
     * The Canvas is drawn with every update of the display, so the window is measured only when it was resized.
     */
    getShownSize = (): { width: number; height: number } => {
        const { width, height } = this.getStyle();
        const space = this._windowSpace ?? { width: 0, height: 0 };
        return { width: Math.max(width, space.width), height: Math.max(height, space.height) };
    };

    private isInBrowser = () => {
        return g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode() === "web";
    };

    // ------------------- elements ---------------------

    // not a .memo()
    private _Element = () => {
        return (
            <>
                <this._BodyElement></this._BodyElement>
                {this.showSidebar() ? this._sidebar.getElement() : null}
            </>
        );
    };

    private _BodyElement = () => {
        React.useEffect(() => {
            if (this.inputTdlVerifyResult !== "") {
                // show an error prompt
                const prompt = g_widgets1.getRoot().getDisplayWindowClient().getPrompt();
                prompt.createElement("dialog-message-box", {
                    messageType: "error",
                    humanReadableMessages: [
                        "The Canvas definition in this TDL file is invalid.",
                        "TDM has loaded the default Canvas instead.",
                        "Check and correct the Canvas in the TDL file.",
                    ],
                    rawMessages: [this.inputTdlVerifyResult],
                });
            }
        }, []);
        return <div ref={this._bodyRef} style={{
            ...this._style,
            ...this.getShownSize(),
            backgroundImage: this.gridLineImage(),
            backgroundSize: `${this.getXGridSize()}px ${this.getYGridSize()}px`,
            backgroundPosition: this.calcGridPosition(),
            outline: this.isInBrowser() ? "1px solid black" : "none",
        }}
            onMouseDown={this._handleMouseDown}
        >
        </div>;
    };

    private isGridShown = (): boolean => this.getShowGrid() && g_widgets1.isEditing();

    /** The Canvas stays in the window while the widgets scroll. Its grid scrolls, too, so that it shows where a widget snaps. */
    private calcGridPosition = (): string | undefined => {
        return this.isGridShown() ? `${-getScrollLeft()}px ${-getScrollTop()}px` : undefined;
    };

    private handleWindowScroll = () => {
        const body = this._bodyRef.current;
        if (body !== null && this.isGridShown()) {
            body.style.backgroundPosition = this.calcGridPosition()!;
        }
    };

    // grid line background
    gridLineImage = (): string => {
        if (!this.isGridShown()) {
            return "";
        }

        const gridLines: string[] = [];
        const gridColor = this.getGridColor();

        // xGridSize is the horizontal spacing, so it produces vertical lines.
        if (this.getXGridSize() > 2.5) {
            gridLines.push(`repeating-linear-gradient(90deg, ${gridColor} 0 1px, transparent 1px 100%)`);
        }

        // yGridSize is the vertical spacing, so it produces horizontal lines.
        if (this.getYGridSize() > 2.5) {
            gridLines.push(`repeating-linear-gradient(${gridColor} 0 1px, transparent 1px 100%)`);
        }

        return gridLines.join(", ");
    };

    // only one widget shows its sidebar
    private showSidebar = (): boolean => {
        return g_widgets1.isEditing() && g_widgets1.getWidgetsSidebar().getSidebarWidgetKey() === this.getWidgetKey();
    };

    getElement = () => {
        return <this._Element key={this._widgetKey}></this._Element>;
    };

    // --------------------- macros and tdl -------------------------

    /**
     * The macros of the display in this window. The first one with a name wins:
     *  - the macros that the user, or the button that opened this display, provided. They may contain the macros
     *    of the parent window
     *  - the macros of the Canvas, which are saved in the TDL file
     * In a display from a .bob file it is the other way round, as in Phoebus.
     *
     * This is the only place that decides on this order. Everything that expands a PV name or a file name
     * uses it, otherwise a display could read one device and write to another one.
     */
    getAllMacros = () => {
        const externalMacros = g_widgets1.getRoot().getExternalMacros();
        return this._isPhoebus ? Macros.forPhoebusDisplay(this.getMacros(), externalMacros) : Macros.fromMacros(externalMacros, this.getMacros());
    };

    static generateDefaultTdl = (): type_Canvas_tdl => {
        return structuredClone(defaultCanvasTdl);
    };

    getTdlCopy = (): type_Canvas_tdl => {
        return {
            type: "Canvas",
            widgetKey: "Canvas",
            key: "Canvas",
            style: structuredClone(this.getStyle()) as type_Canvas_tdl["style"],
            macros: structuredClone(this.getMacros().getArr()),
            windowName: this.getWindowName(),
            script: this.getScript(),
            xGridSize: this.getXGridSize(),
            yGridSize: this.getYGridSize(),
            gridColor: this.getGridColor(),
            showGrid: this.getShowGrid(),
            widgetEdgeSnapSize: this.getWidgetEdgeSnapSize(),
            isUtilityWindow: this.isUtilityWindow(),
            ...(this._isPhoebus ? { phoebus: true } : {}),
        };
    };

    // ------------------ getters and setters -------------------------

    getWidgetKey = (): string => {
        return this._widgetKey;
    };

    getStyle = (): Record<string, any> => {
        return this._style;
    };

    getSidebar = (): CanvasSidebar => {
        return this._sidebar;
    };

    getMacros = (): Macros => {
        return this._macros;
    };

    isUtilityWindow = () => {
        return this._isUtilityWindow;
    }

    getWindowName = () => {
        return this._windowName;
    };

    setWindowName = (newName: string) => {
        this._windowName = newName;
    };

    getScript = () => {
        return this._script;
    };

    setScript = (newScript: string) => {
        this._script = newScript;
    };

    getXGridSize = () => {
        return this._xGridSize;
    }

    setXGridSize = (newSize: number) => {
        this._xGridSize = newSize;
    }

    getYGridSize = () => {
        return this._yGridSize;
    }

    setYGridSize = (newSize: number) => {
        this._yGridSize = newSize;
    }

    getGridColor = () => {
        return this._gridColor;
    }

    setGridColor = (newColor: string) => {
        this._gridColor = newColor;
    }

    getShowGrid = () => {
        return this._showGrid;
    }

    setShowGrid = (newSetting: boolean) => {
        this._showGrid = newSetting;
    }

    getWidgetEdgeSnapSize = () => {
        return this._widgetEdgeSnapSize;
    }

    setWidgetEdgeSnapSize = (newSize: number) => {
        this._widgetEdgeSnapSize = newSize;
    }
}
