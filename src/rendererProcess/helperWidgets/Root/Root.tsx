import * as React from "react";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight, type_tdl } from "../../../common/GlobalVariables";
import { g_setWidgets1, g_widgets1 } from "../../global/GlobalVariables";
import type { type_widget } from "../../widgets/WidgetCreator";
import { rendererWindowState, WindowState } from "../../windows/DisplayWindow/WindowState";
import { DisplayWindowClient } from "../../windows/DisplayWindow/DisplayWindowClient";
import { Log } from "../../../common/Log";
import { ActionButton } from "../../widgets/ActionButton/ActionButton";
import { Macros } from "../../../common/Macros";
import { ChannelsManager } from "../../channel/ChannelsManager";
import { WidgetsManager } from "../../widgets/WidgetsManager";
import { WindowModeController } from "../../windows/DisplayWindow/WindowModeController";
import { WindowAttachedScript } from "../../windows/DisplayWindow/WindowAttachedScript";
import { PeekComponents } from "../PeekComponents/PeekComponents";
import { WidgetChunks } from "./WidgetChunks";

/**
 * Update the widgets.
 */
export let g_flushWidgets: (widgetKeys?: string[]) => void;

/**
 * Represents the root JSX elements. All widgets, including `Canvas`, `BaseWidget` and `GroupSelection2`, are
 * its children. <br>
 *
 * This object is re-created whenever a new tdl file arrives at display window
 */
export class Root {
    /**
     * Draw the widgets again, assigned inside _Element
     */
    private _setWidgets: any = undefined;
    private _displayWindowClient: DisplayWindowClient;

    private readonly _channelsManager: ChannelsManager;
    private readonly _widgetsManager: WidgetsManager;
    private readonly _windowState: WindowState;
    private readonly _windowModeController: WindowModeController;
    private readonly _windowAttachedScript: WindowAttachedScript;
    private readonly _peekComponents: PeekComponents;
    private readonly _widgetChunks = new WidgetChunks();

    /**
     * The initial mode of this display window: editing or operating.
     */
    private readonly _initialMode: rendererWindowState.editing | rendererWindowState.operating;

    /**
     * Whether this display window can be edited.
     */
    private readonly _editable: boolean;

    /**
     * Macros set by upper-level window
     */
    private readonly _externalMacros: Macros;

    private _dropDownsTimer: ReturnType<typeof setTimeout> | undefined = undefined;

    isNewTdl: boolean = true;
    // the next TDL may arrive before this one is rendered, so the number is read when this Root is created
    private readonly _newTdlUpdateId: number | undefined;

    constructor(
        tdl: type_tdl,
        displayWindowClient: DisplayWindowClient,
        initialMode: rendererWindowState.editing | rendererWindowState.operating,
        editable: boolean,
        externalMacros: Macros, // go to Canvas
    ) {
        this._displayWindowClient = displayWindowClient;
        this._newTdlUpdateId = displayWindowClient.getIpcManager().getNewTdlUpdateId();
        this._initialMode = initialMode;
        this._editable = editable;
        this._externalMacros = externalMacros;
        // A new TDL (including undo/redo) replaces the previous display in this renderer.
        g_widgets1?.getRoot().dispose();
        this._windowState = new WindowState(this);
        this._channelsManager = new ChannelsManager(this);
        this._windowModeController = new WindowModeController(this);
        this._windowAttachedScript = new WindowAttachedScript(this);
        this._peekComponents = new PeekComponents();
        this._widgetsManager = new WidgetsManager(this, tdl.Canvas);
        g_setWidgets1(this._widgetsManager);
        g_flushWidgets = this.flushWidgets;
        this._widgetsManager.getWidgetCreator().loadWidgets(tdl);
    }

    dispose = () => {
        // an answer or a command would reach the next display
        this.getDisplayWindowClient().getPrompt().removeConfirmation();
        this.getDisplayWindowClient().getContextMenu().hideElement();
        this.getDisplayWindowClient().getSymbolGallery().removeElement();
        this.getWindowModeController().cancel();
        this.getWindowAttachedScript().terminateScript();
        const widgets = this.getWidgetsManager();
        // their window listeners must not reach the next display
        widgets.getWidgetCreator().getMouseCreator().cancel(false);
        widgets.getMouseSelectionRegionWidget()?.stopListeners();
        for (const key of widgets.getBaseWidgets().keys()) widgets.getBaseWidget(key)?.dispose();
        this.getChannelsManager().destroyAllChannels();
        this.getPeekComponents().removeChannelNamePeekDiv();
        widgets.getCanvasWidget().dispose();
        clearTimeout(this._dropDownsTimer);
    };

    /** Tell the main process that the TDL it has sent is on the page. */
    reportNewTdl = () => {
        const displayWindowClient = this.getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("new-tdl-rendered", {
            displayWindowId: displayWindowClient.getWindowId(),
            windowName: this.getWidgetsManager().getCanvasWidget().getWindowName(),
            tdlFileName: displayWindowClient.getTdlFileName(),
            mode: this.getWindowState().isEditing() ? "editing" : "operating",
            updateId: this._newTdlUpdateId,
        });
    };

    /** Render the dropdown menus in small groups, all at once would block a page with many buttons. */
    private activateDropDowns = (buttons: ActionButton[], delay: number) => {
        if (buttons.length === 0) {
            return;
        }
        this._dropDownsTimer = setTimeout(() => {
            for (const button of buttons.slice(0, 10)) {
                button.activateDropDown();
            }
            this.activateDropDowns(buttons.slice(10), 0);
        }, delay);
    };

    // ------------------------ elements -------------------------

    flushWidgets = (notMemoedWidgets: string[] = []) => {
        try {
            for (const widgetKey of notMemoedWidgets) {
                this.getWidgetsManager().markForRedraw(widgetKey);
            }
            if (this._setWidgets !== undefined) {
                this._setWidgets(this.getWidgetsManager().getWidgets());
            }
        } catch (e) {
            Log.error(e);
        }
    };

    // singleton class
    private _Element = () => {
        // synchronize with an object g_widgets
        const [widgets, setWidgets] = React.useState<ReadonlyMap<string, type_widget | undefined>>(() => this.getWidgetsManager().getWidgets());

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
                this.reportNewTdl();
                Log.info("New tdl", this.getDisplayWindowClient().getTdlFileName(), "rendered")

                // lazy render ActionButtons
                // because this rendering only happens once, for newly created ActionButton widget,
                // the dropdown is not activated here, but in jobsAsOperatingModeBegins()
                const buttons = [...widgets.values()].filter((widget) => widget instanceof ActionButton && widget.getActions().length > 1);
                this.activateDropDowns(buttons as ActionButton[], 50 + 0.1 * widgets.size);
            }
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
                {/* a selected widget is not in there, it is rendered under the GroupSelection2 widget */}
                {this._widgetChunks.arrange(widgets).map(({ id, widgets }) => (
                    <div key={id}>{widgets.map((widget) => widget.getElement())}</div>
                ))}
            </div>
        );
    };

    // ------------------------ getters and setters -------------------------
    getExternalMacros = () => {
        return this._externalMacros;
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
