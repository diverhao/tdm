import { Log } from "../../../common/Log";
import type { Root } from "../../helperWidgets/Root/Root";
import { BaseWidget } from "../../widgets/BaseWidget/BaseWidget";
import { rendererWindowState } from "./WindowState";

type DisplayMode = rendererWindowState.operating | rendererWindowState.editing;

/** Switches the display between editing and operating mode. */
export class WindowModeController {
    private _onRendered?: () => void;
    private _transition = 0;

    constructor(private readonly _root: Root) {}

    getRoot = () => this._root;

    rendered = () => {
        this._onRendered?.();
        this._onRendered = undefined;
    };

    cancel = () => {
        this._transition++;
        this.rendered();
    };

    /** A large display gets an initial paint before rule evaluation and subscriptions. */
    private shouldWaitForPaint = () => {
        const widgets = this.getRoot().getWidgetsManager().getBaseWidgets();
        let cost = widgets.size;
        for (const widget of widgets.values()) {
            cost += (widget?.getRules()?.getRules().length ?? 0) * 0.7;
            if (cost > 5000) {
                return true;
            }
        }
        return false;
    };

    /**
     * The rows and saved values of a PV Table and the PV of a Probe or PV Monitor can be changed while the display runs,
     * and they are saved with it. They get an undo step of their own when the display is edited again, otherwise they
     * would be lost when the first edit is undone.
     */
    private registerOperatorChanges = () => {
        const history = this.getRoot().getDisplayWindowClient().getActionHistory();
        for (const [widgetKey, widget] of this.getRoot().getWidgetsManager().getWidgetsForSave()) {
            if (widget instanceof BaseWidget && ["PvTable", "Probe", "PvMonitor"].includes(widget.getType())
                && history.isWidgetChanged(widgetKey, widget.getTdlCopy(false))) {
                history.registerAction();
                return;
            }
        }
    };

    setMode = async (mode: DisplayMode, flush: boolean, releaseChannels: boolean) => {
        const root = this.getRoot();
        const widgets = root.getWidgetsManager();
        const state = root.getWindowState();
        if (mode === state.getState() && !flush) {
            return;
        }
        this.cancel();
        const transition = this._transition;
        // give up what the mouse has begun: a widget that is being drawn, or a selection rectangle
        widgets.getWidgetCreator().getMouseCreator().cancel(false);
        widgets.removeMouseSelectionRegion();
        widgets.deselectAllWidgets(false);
        widgets.getCanvasWidget().registerResize();
        if (mode === rendererWindowState.editing && !state.isEditing()) {
            this.registerOperatorChanges();
        }
        if (releaseChannels) {
            root.getChannelsManager().destroyAllChannels();
        }
        if (mode === rendererWindowState.operating) {
            widgets.refreshRepeaters();
        }
        state.setState(mode);
        widgets.getCanvasWidget().fitWindow();

        if (!state.isEditing() && flush && this.shouldWaitForPaint()) {
            const painted = new Promise<void>(resolve => { this._onRendered = resolve; });
            root.flushWidgets();
            await painted;
            if (transition !== this._transition) {
                return;
            }
        }

        // Repeaters may change the registry during the transition.
        for (const key of widgets.getWidgets().keys()) {
            try {
                const widget = widgets.getWidget(key, true);
                if (widget === undefined) {
                    // for example a row that its Repeater has just removed, nobody would take its redraw mark away
                    continue;
                }
                if (widget instanceof BaseWidget) {
                    if (mode === rendererWindowState.operating) {
                        widget.jobsAsOperatingModeBegins();
                    } else {
                        widget.jobsAsEditingModeBegins();
                    }
                }
                widgets.markForRedraw(key);
            } catch (error) {
                Log.error(error);
            }
        }
        if (mode === rendererWindowState.operating) {
            root.getChannelsManager().connectAllChannels();
        }
        if (flush) {
            root.flushWidgets();
        }
        if (mode === rendererWindowState.operating) {
            root.getWindowAttachedScript().runScript();
        } else {
            root.getWindowAttachedScript().terminateScript();
        }
    };
}
