import { g_flushWidgets } from "../helperWidgets/Root/Root";
import { SidebarWidgetsList } from "../helperWidgets/SidebarComponents/SidebarWidgetsList";
import type { WidgetsManager } from "./WidgetsManager";

/**
 * Track and update which widget's sidebar is shown in a display.
 *
 * Owned by {@link WidgetsManager}, which creates it and exposes it through
 * {@link WidgetsManager.getWidgetsSidebar}.
 */
export class WidgetsSidebar {
    private readonly _widgetsManager: WidgetsManager;
    private _sidebarWidgetKey = "Canvas";
    private readonly _sidebarWidgetsList = new SidebarWidgetsList();

    /**
     * Create a sidebar helper backed by the supplied widget registry.
     *
     * @param widgetsManager Manager used for widget lookup and window state.
     */
    constructor(widgetsManager: WidgetsManager) {
        this._widgetsManager = widgetsManager;
    }

    /**
     * Return the manager used by this sidebar helper.
     *
     * @returns The manager supplied to the constructor.
     */
    getWidgetsManager = (): WidgetsManager => {
        return this._widgetsManager;
    };

    /**
     * Recalculate the sidebar for the current selection while in editing mode.
     *
     * Delegates layout and sidebar updates to GroupSelection2: no selection shows
     * the Canvas sidebar, one selection shows that widget's sidebar, and multiple
     * selections show the group sidebar. Outside editing mode, does nothing.
     *
     * @param doFlush Whether the delegated sidebar update should flush immediately.
     */
    updateSidebar = (doFlush: boolean) => {
        if (this.getWidgetsManager().getRoot().getWindowState().isEditing()) {
            const group = this.getWidgetsManager().getGroupSelection2Widget();
            group.calcAndSetSidebar(doFlush);
        }
    };


    /**
     * Set the widget key whose sidebar is shown. Invoked by GroupSelection2.calcAndSetSidebar().
     * Note: do not directly used to set the sidebar. Use GroupSelection2.calcAndSetSidebar() to set the sidebar.
     * @param {string} widgetKey
     * @param {boolean} doFlush
     */
    setSidebarWidgetKey = (widgetKey: string, doFlush: boolean): void => {
        this._sidebarWidgetKey = widgetKey;
        this.getWidgetsManager().markForRedraw(widgetKey);
        if (doFlush) {
            g_flushWidgets();
        }
    };

    /**
     * Get the widget key whose sidebar is shown
     * @returns {string} The widget key of sidebar's main widget
     */
    getSidebarWidgetKey = (): string => {
        return this._sidebarWidgetKey;
    };


    getSidebarWidgetsList = () => {
        return this._sidebarWidgetsList;
    }

}