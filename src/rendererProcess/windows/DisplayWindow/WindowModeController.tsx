import { Log } from "../../../common/Log";
import { calcSidebarWidth, getWindowVerticalScrollBarWidth } from "../../global/GlobalVariables";
import type { Root } from "../../helperWidgets/Root/Root";
import { BaseWidget } from "../../widgets/BaseWidget/BaseWidget";
import { rendererWindowState } from "./WindowState";

type DisplayMode = rendererWindowState.operating | rendererWindowState.editing;

export class WindowModeController {
    constructor(private readonly _root: Root) {}

    getRoot = () => this._root;

    private _onRendered?: () => void;
    private _transition = 0;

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

    setMode = async (mode: DisplayMode, flush: boolean, releaseChannels: boolean) => {
        const root = this.getRoot();
        const widgets = root.getWidgetsManager();
        const state = root.getWindowState();
        const previous = state.getState();
        if (mode === previous && !flush) {
            return;
        }
        this.cancel();
        const transition = this._transition;
        widgets.deselectAllWidgets(false);
        if (releaseChannels) {
            root.getChannelsManager().destroyAllChannels();
        }
        state.setState(mode);
        const { width, height } = widgets.getCanvasWidget().getStyle();
        const sidebar = state.isEditing() ? calcSidebarWidth() + getWindowVerticalScrollBarWidth() : 0;
        window.resizeTo(width + sidebar + window.outerWidth - window.innerWidth, height + window.outerHeight - window.innerHeight);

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
                if (widget instanceof BaseWidget) {
                    if (mode === rendererWindowState.operating) {
                        widget.jobsAsOperatingModeBegins();
                    } else {
                        widget.jobsAsEditingModeBegins();
                    }
                    widget.setMode(mode, previous);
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
