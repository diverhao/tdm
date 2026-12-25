import * as React from "react";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { type_widget } from "../../widgets/WidgetCreator";
import { g_setWidgets1 } from "../../global/GlobalVariables";
import { rendererWindowState } from "../../windows/DisplayWindow/WindowState";
import { DisplayWindowClient } from "../../windows/DisplayWindow/DisplayWindowClient";
import { type_tdl } from "../../../common/GlobalVariables";
import { Log } from "../../../common/Log";
import { ActionButton } from "../../widgets/ActionButton/ActionButton";
import { Macros } from "../../../common/Macros";
import { ChannelsManager } from "../../channel/ChannelsManager";
import { WidgetsManager } from "../../widgets/WidgetsManager";
import { WindowState } from "../../windows/DisplayWindow/WindowState";
import { WindowModeController } from "../../windows/DisplayWindow/WindowModeController";
import { WindowAttachedScript } from "../../windows/DisplayWindow/WindowAttachedScript";
import { PeekComponents } from "../PeekComponents/PeekComponents";

/**
 * Update the widgets.
 */
export let g_flushWidgets: (widgetKeys?: string[]) => void;

// todo: macros
/**
 * Represents the root JSX elements. All widgets, including `Canvas`, `BaseWidget` and `GroupSelection2`, are
 * its children. <br>
 *
 * This object is re-created whenever a new tdl file arrives at display window
 */
export class Root {
    /**
     * Update widgets <br>
     *
     * Stolen from _Element
     */
    private _setWidgets: any = undefined;
    private _displayWindowClient: DisplayWindowClient;

    private readonly _channelsManager: ChannelsManager;
    private readonly _widgetsManager: WidgetsManager;
    private readonly _windowState: WindowState;
    private readonly _windowModeController: WindowModeController;
    private readonly _windowAttachedScript: WindowAttachedScript;
    private readonly _peekComponents: PeekComponents;

    /**
     * The inital mode of this display window: editing or operating.
     */
    private readonly _initialMode: rendererWindowState.editing | rendererWindowState.operating;

    /**
     * If this display window editable.
     */
    private readonly _editable: boolean;

    /**
     * Macros set by upper-level window
     */
    private _externalMacros: Macros;
    private _useExternalMacros: boolean;

    isNewTdl: boolean = true;

    constructor(
        tdl: type_tdl,
        displayWindowClient: DisplayWindowClient,
        initialMode: rendererWindowState.editing | rendererWindowState.operating,
        editable: boolean,
        externalMacros: Macros, // go to Canvas
        useExternalMacros: boolean // go to Canvas
    ) {
        this._displayWindowClient = displayWindowClient;
        this._initialMode = initialMode;
        this._editable = editable;
        this._externalMacros = externalMacros;
        this._useExternalMacros = useExternalMacros;
        // A new TDL (including undo/redo) replaces the previous display in this renderer.
        g_widgets1?.getRoot().dispose();
        this._windowState = new WindowState(this);
        this._channelsManager = new ChannelsManager(this);
        this._windowModeController = new WindowModeController(this);
        this._windowAttachedScript = new WindowAttachedScript(this);
        this._peekComponents = new PeekComponents(this);
        this._widgetsManager = new WidgetsManager(this, tdl.Canvas);
        g_setWidgets1(this._widgetsManager);
        g_flushWidgets = this.flushWidgets;
        this._widgetsManager.getWidgetCreator().loadWidgets(tdl);
    }

    dispose = () => {
        this.getWindowModeController().cancel();
        this.getWindowAttachedScript().terminateScript();
        const widgets = this.getWidgetsManager();
        for (const key of widgets.getBaseWidgets().keys()) widgets.getBaseWidget(key)?.clearSchedule();
        this.getChannelsManager().destroyAllChannels();
        this.getPeekComponents().removeChannelNamePeekDiv();
        window.removeEventListener("resize", this.getWidgetsManager().getCanvasWidget().handleWindowResize);
    };

    // ------------------------ elements -------------------------
    flushWidgets = (notMemoedWidgets: string[] = []) => {
        try {
            for (let widgetKey of notMemoedWidgets) {
                this.getWidgetsManager().markForRedraw(widgetKey);
            }
            if (this._setWidgets !== undefined) {
                this._setWidgets([...this.getWidgetsManager().getWidgets().values()]);
            }
        } catch (e) {
            Log.error(e);
        }
    };

    // singleton class
    private _Element = () => {
        // synchronize with an object g_widgets
        const [widgets, setWidgets] = React.useState<(type_widget | undefined)[]>([...this.getWidgetsManager().getWidgets().values()]);

        // always use brutal force!
        this._setWidgets = setWidgets;

        if (this.isNewTdl) {
            Log.info("Start to render new tdl", this.getDisplayWindowClient().getTdlFileName());
        }

        React.useEffect(() => {
            setTimeout(() => {
                this.getWindowModeController().rendered();
            }, 0)
        })

        React.useEffect(() => {
            if (this.isNewTdl) {
                this.isNewTdl = false;
                const displayWindowClient = this.getDisplayWindowClient();
                const displayWindowId = displayWindowClient.getWindowId();
                const ipcManager = displayWindowClient.getIpcManager();
                const canvas = this.getWidgetsManager().getCanvasWidget();
                const windowName = canvas.getWindowName();
                const tdlFileName = displayWindowClient.getTdlFileName();
                const mode = this.getWindowState().isEditing() ? "editing" : "operating";
                ipcManager.sendFromRendererProcess("new-tdl-rendered",
                    {
                        displayWindowId: displayWindowId,
                        windowName: windowName,
                        tdlFileName: tdlFileName,
                        mode: mode
                    }
                );
                Log.info("New tdl", this.getDisplayWindowClient().getTdlFileName(), "rendered")

                // lazy render ActionButtons
                // because this rendering only happens once, for newly created ActionButton widget, 
                // the dropdown is not activated here, but in jobsAsOperatingModeBegins()
                setTimeout(() => {
                    for (const widget of widgets) {
                        if (widget !== undefined && widget instanceof ActionButton && widget.getActions().length > 1) {
                            widget.setDropDownActivated((value: any) => {
                                return true;
                            });
                        }
                    }
                }, 50 + 0.1 * widgets.length);
            }
            // todo: history
            // g_widgets1.getEditorHistory().setIsValidHistory(true);
            // g_widgets1.addToHistories([...this.getWidgetsManager().getWidgets().keys()], g_widgets1.getWidgetsIndices([...this.getWidgetsManager().getWidgets().keys()]));
        }, []);

        // "Root" does not need a size, it is the parent of "Canvas" and any widgets
        // we only need to change the size of "Canvas"
        return (
            <div
                style={{
                    // default font
                    fontSize: defaultFontSize,
                    fontFamily: defaultFontFamily,
                    fontStyle: defaultFontStyle,
                    fontWeight: defaultFontWeight,
                }}
            >
                {widgets.map((widget: any) => {
                    // widget is null when it is selected and stored in GroupSelection2._widgets
                    // In this case, this widget is rendered under GroupSelection2 widget
                    if (widget === undefined) {
                        return null;
                    }

                    return widget.getElement();
                })}
            </div>
        );
    };

    // ------------------------ getters and setters -------------------------
    getExternalMacros = () => {
        return this._externalMacros;
    };

    getUseExternalMacros = () => {
        return this._useExternalMacros;
    };

    setUseExternalMacros = (use: boolean) => {
        this._useExternalMacros = use;
    };

    getDisplayWindowClient = () => {
        return this._displayWindowClient;
    };

    getEditable = () => {
        return this._editable;
    };

    getElement = (): React.JSX.Element => {
        return <this._Element></this._Element>;
    };

    getInitialMode = () => {
        return this._initialMode;
    };

    /**
     * Get the manager of all channels in this display window.
     *
     * There is one per window, created with this Root and never replaced.
     */
    getChannelsManager = (): ChannelsManager => {
        return this._channelsManager;
    };

    /**
     * Get the manager of all widgets in this display window.
     *
     * There is one per window, created with this Root and never replaced.
     */
    getWidgetsManager = (): WidgetsManager => {
        return this._widgetsManager;
    };

    /**
     * Get the state of this display window.
     *
     * There is one per window, created with this Root and never replaced.
     */
    getWindowState = (): WindowState => {
        return this._windowState;
    };

    getWindowModeController = (): WindowModeController => {
        return this._windowModeController;
    };

    getWindowAttachedScript = (): WindowAttachedScript => {
        return this._windowAttachedScript;
    };

    /**
     * Get the helper that shows and removes the channel-name peek pop-up.
     *
     * There is one per window, created with this Root and never replaced.
     */
    getPeekComponents = (): PeekComponents => {
        return this._peekComponents;
    };
}
