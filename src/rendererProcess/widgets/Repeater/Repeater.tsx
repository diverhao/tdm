import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { RepeaterSidebar } from "./RepeaterSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { type_base_widget_tdl, defaultRepeaterTdl, type_macros_tdl, type_Repeater_tdl } from "../../../common/types/type_widget_tdl";
import { v4 as uuidv4 } from "uuid";
import { rendererWindowState } from "../../windows/DisplayWindow/WindowState";
import { Macros } from "../../../common/Macros";
import { Log } from "../../../common/Log";
import { Group } from "../Group/Group";
import { coversRotatedWidget, coversWidget } from "../coversWidget";
import { renewWidgetKeys } from "../renewWidgetKeys";
import { setWidgetsHidden } from "../setWidgetsHidden";
import type { type_widget } from "../WidgetCreator";

/** A turned widget belongs to a Repeater if it is inside its frame as it is seen, or without its angle as in older files. */
const containsWidget = (outer: BaseWidget, inner: BaseWidget): boolean => coversRotatedWidget(outer, inner) || coversWidget(outer, inner);

/** Whether some part of a widget is on top of another one, without their angles */
const overlaps = (widget1: BaseWidget, widget2: BaseWidget): boolean => {
    const [a, b] = [widget1.getStyle(), widget2.getStyle()];
    return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
};

export class Repeater extends BaseWidget {

    private _templateWidgetKeys: string[] = [];
    private _templateWidgets: BaseWidget[] = [];
    private _dynamicWidgetKeys: string[] = [];
    private _isSettingMembersHidden = false;

    private _widgetsMacros: Macros[] = [];
    private readonly _groupName: string = `repeater_group_${uuidv4()}`;

    constructor(widgetTdl: type_Repeater_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._templateWidgetKeys = structuredClone(widgetTdl["widgetKeys"]);
        for (const macros of widgetTdl["widgetsMacros"]) {
            this._widgetsMacros.push(new Macros(macros));
        }
        // in operating mode the display does not know the template widgets
        this.addCleanup(() => this.getTemplateWidgets().forEach(widget => widget.dispose()));
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        // a mount also happens on every selection, so an order that works is left alone
        React.useEffect(() => {
            if (this.isBeingDrawn() || this.isInFrontOfTemplates()) {
                g_widgets1.getWidgetEditor().moveWidgetsInZ([this.getWidgetKey()], "back", false);
            }
        }, []);

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <>
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this._sidebar?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={this.getElementBodyRawStyle()}>
                <this._ElementArea></this._ElementArea>
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    _ElementArea = ({ }: any): React.JSX.Element => {
        React.useEffect(() => {
            this._updateCoverage();
        }, [])

        const whiteSpace = this.getText().wrapWord ? "pre-line" : "nowrap";
        const justifyContent = this.getText().horizontalAlign;
        const alignItems = this.getText().verticalAlign;
        const fontFamily = this.getStyle().fontFamily;
        const fontSize = this.getStyle().fontSize;
        const fontStyle = this.getStyle().fontStyle;
        const fontWeight = this.getStyle().fontWeight;
        const outline = this._getElementAreaRawOutlineStyle();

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
                    whiteSpace: whiteSpace,
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    fontFamily: fontFamily,
                    fontSize: fontSize,
                    fontStyle: fontStyle,
                    fontWeight: fontWeight,
                    outline: outline,
                }}
                onMouseDown={(event: any) => { this._updateCoverage(); this._handleMouseDown(event); }}
                onDoubleClick={this._handleMouseDoubleClick}
            >
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // --------------------- GUI related --------------------------

    protected finishResizing() {
        super.finishResizing();
        this._updateCoverage();
    }

    /**
     * update the coverage of this Repeater widget. 2 data are updated:
     *
     * (1) Repeater._templateWidgetKeys. It is for expanding the template widgets.
     *
     * (2) BaseWidget._groupNames, where the BaseWidget is a template widget.
     *     It is for selecting the template widgets using mouse.
     *
     */
    private _updateCoverage = () => {
        if (!g_widgets1.isEditing()) {
            return;
        }

        // (1)
        this.refreshTemplateWidgetKeys();

        // (2)
        const widgets = [...g_widgets1.getWidgets2().values()];
        const coveredWidgets = new Set(this.getCoveredWidgets(widgets));
        const otherGroupNames = new Set(widgets.map(widget =>
            widget instanceof Repeater && widget !== this ? widget.getGroupName() : undefined));
        // The last name is the outermost group: groups that contain this Repeater, for example one that the user made
        // with other widgets, stay around its own group. All other groups of the templates are inside of it.
        const outerGroupNames = new Set(this.getGroupNames().filter(name => name !== this.getGroupName()));

        for (const widget of widgets) {

            if (!(widget instanceof BaseWidget)) {
                continue;
            }

            // remove this Repeater's group from widget's group. The names are new in every session, so names
            // from the file belong to no Repeater anymore and are removed, too
            const groupNames = widget.getGroupNames();
            for (let ii = groupNames.length - 1; ii >= 0; ii--) {
                if (groupNames[ii].startsWith("repeater_group_") && !otherGroupNames.has(groupNames[ii])) {
                    groupNames.splice(ii, 1);
                }
            }

            if (coveredWidgets.has(widget)) {
                const outerIndex = groupNames.findIndex(name => outerGroupNames.has(name));
                groupNames.splice(outerIndex === -1 ? groupNames.length : outerIndex, 0, this.getGroupName());
            }
        }
    };

    /**
     * Find the template widgets again. The user can have created, moved or removed some of them.
     *
     * It is needed before the display starts to operate and before it is saved. It goes over all widgets, so it is
     * not done while a widget is being moved.
     */
    refreshTemplateWidgetKeys = () => {
        const coveredWidgets = this.getCoveredWidgets([...g_widgets1.getWidgets2().values()]);
        const keys = new Set(coveredWidgets.filter(widget => widget !== this).map(widget => widget.getWidgetKey()));
        // A template can leave by itself. Release its old selection group immediately, without grouping the
        // widget being edited with a new frame just because the display saved a step of the undo history.
        for (const key of this.getTemplateWidgetKeys()) {
            if (keys.has(key)) continue;
            const names = g_widgets1.getBaseWidget(key)?.getGroupNames();
            if (names === undefined) continue;
            const index = names.indexOf(this.getGroupName());
            if (index >= 0) names.splice(index, 1);
        }
        this._templateWidgetKeys = [...keys];
    }

    /**
     * The template widgets as they are now, and the Repeater itself. All of them lie completely inside this Repeater.
     *
     * As in a Group, a widget that belongs to it stays, and a new one must be visible: the tabs of a Group can have
     * Repeaters at the same place, and none of them takes the widgets of another tab.
     */
    private getCoveredWidgets = (widgets: type_widget[]): BaseWidget[] => {
        const insideWidgets = widgets.filter((widget): widget is BaseWidget => widget instanceof BaseWidget && containsWidget(this, widget));

        const coveredKeys = new Set([this.getWidgetKey()]);
        const templateWidgetKeys = new Set(this.getTemplateWidgetKeys());
        const neighborKeys = this.getTemplateKeysOfNeighbors(widgets);
        const otherTabKeys = this.getKeysOnOtherTabs();
        for (const widget of insideWidgets) {
            const widgetKey = widget.getWidgetKey();
            if (templateWidgetKeys.has(widgetKey) || (!neighborKeys.has(widgetKey) && this.isNewTemplate(widget))) {
                coveredKeys.add(widgetKey);
                if (widget instanceof Group) {
                    // also those on its closed tabs
                    widget.getMemberKeys().forEach(widgetKey => coveredKeys.add(widgetKey));
                }
            }
        }
        otherTabKeys.forEach(widgetKey => coveredKeys.delete(widgetKey));
        return insideWidgets.filter(widget => {
            if (!coveredKeys.has(widget.getWidgetKey())) {
                return false;
            }
            // For coincident frames keep the saved parent-child relationship. If both or neither claim the
            // other, the frame behind is the parent. A mutual link would reverse the stack on every mount.
            if (widget instanceof Repeater && widget !== this && containsWidget(widget, this)) {
                const owns = templateWidgetKeys.has(widget.getWidgetKey());
                const owned = widget.getTemplateWidgetKeys().includes(this.getWidgetKey());
                return owns === owned ? widgets.indexOf(this) < widgets.indexOf(widget) : owns;
            }
            return true;
        });
    };

    /** A widget inside this Repeater becomes a template if it is visible and if it is not the Group around this Repeater. */
    private isNewTemplate = (widget: BaseWidget): boolean => {
        return !this.isHidden() && !widget.isHidden()
            && !(widget instanceof Group && widget.getMemberKeys().has(this.getWidgetKey()));
    }

    /**
     * The template widgets of the Repeaters that lie only partly over this one, such as the original of a copy that was
     * just pasted beside it. They stay there.
     */
    private getTemplateKeysOfNeighbors = (widgets: type_widget[]): Set<string> => {
        const templateKeys = new Set<string>();
        for (const repeater of widgets) {
            if (!(repeater instanceof Repeater) || containsWidget(repeater, this) || containsWidget(this, repeater)) {
                continue;
            }
            for (const widgetKey of repeater.getTemplateWidgetKeys()) {
                const widget = g_widgets1.getBaseWidget(widgetKey);
                if (widget !== undefined && containsWidget(repeater, widget)) {
                    templateKeys.add(widgetKey);
                }
            }
        }
        return templateKeys;
    };

    /**
     * The widgets on the other tabs of a Group around this Repeater. They are never on the screen together with it, but
     * older files can have them as templates. If the Repeaters of several tabs contain each other, their rows never end.
     */
    private getKeysOnOtherTabs = (): Set<string> => {
        const otherTabKeys = new Set<string>();
        const ownTabKeys = new Set<string>();
        for (const group of g_widgets1.getWidgets2().values()) {
            if (!(group instanceof Group) || !group.getMemberKeys().has(this.getWidgetKey())) {
                continue;
            }
            for (const item of group.getItems()) {
                const memberKeys = group.getMemberKeys([item]);
                const keys = memberKeys.has(this.getWidgetKey()) ? ownTabKeys : otherTabKeys;
                memberKeys.forEach(widgetKey => keys.add(widgetKey));
            }
        }
        ownTabKeys.forEach(widgetKey => otherTabKeys.delete(widgetKey));
        return otherTabKeys;
    }

    /** The user is just creating this Repeater with the mouse. */
    private isBeingDrawn = (): boolean => {
        return g_widgets1.getRendererWindowStatus() === rendererWindowState.creatingWidget && this.isSelected();
    }

    /**
     * In front of its template widgets a Repeater takes their mouse clicks.
     *
     * In an EmbeddedDisplay nobody edits them, and the order belongs to the EmbeddedDisplay.
     */
    private isInFrontOfTemplates = (): boolean => {
        if (this.getEmbeddedDisplayWidgetKey() !== "") {
            return false;
        }
        const templateWidgetKeys = new Set(this.getTemplateWidgetKeys());
        for (const widgetKey of g_widgets1.getBaseWidgets().keys()) {
            if (widgetKey === this.getWidgetKey()) {
                return false;
            }
            if (templateWidgetKeys.has(widgetKey)) {
                return true;
            }
        }
        return false;
    }

    // -------------------- widget lifecycle management ----------------

    jobsAsEditingModeBegins(): void {
        this.restoreTemplateWidgets();
        this.showHiddenTemplateWidgets();
        super.jobsAsEditingModeBegins();
        this.removeDynamicWidgets(true);
    }

    jobsAsOperatingModeBegins(): void {
        this.createDynamicWidgets();
        super.jobsAsOperatingModeBegins();
    }

    /**
     * (1) relocate the template widgets, move them to a temporary array Repeater._templateWidgets
     * 
     * (2) create dynamic widgets based on template widgets and macros
     *
     * (3) run their jobsAsOperatingModeBegins(). A Group or Repeater needs its members for that.
     */
    createDynamicWidgets = () => {

        // the rows exist already, and the template widgets are only held here
        if (this.getTemplateWidgets().length > 0) {
            return;
        }

        const otherTabKeys = this.getKeysOnOtherTabs();
        this._templateWidgetKeys = this.getTemplateWidgetKeys().filter(widgetKey => !otherTabKeys.has(widgetKey));
        this.showHiddenTemplateWidgets();

        // (1)
        // a Repeater inside this one may have made its rows already, its own templates are needed for the copies
        for (const templateWidgetKey of this.getTemplateWidgetKeys()) {
            const templateWidget = g_widgets1.getWidget(templateWidgetKey);
            if (templateWidget instanceof Repeater) {
                templateWidget.restoreTemplateWidgets();
                templateWidget.removeDynamicWidgets(false);
            }
        }
        const templateWidgetTdls: Record<string, any>[] = [];
        for (const templateWidgetKey of this.getTemplateWidgetKeys()) {
            const templateWidget = g_widgets1.getWidget(templateWidgetKey);
            if (templateWidget instanceof BaseWidget) {
                this.getTemplateWidgets().push(templateWidget);
                g_widgets1.getBaseWidgets().set(templateWidgetKey, undefined);
                // nothing draws it, so the mark would stay until the window is closed
                g_widgets1.removeFromForceUpdateWidgets(templateWidgetKey);
                // get tdl copy for these template widgets
                templateWidgetTdls.push(templateWidget.getTdlCopy(false));
            }
        }

        if (templateWidgetTdls.length === 0) {
            return;
        }
        const margin = this.getText()["gap"];

        // Without the angles of the templates: the gaps in the files belong to this distance. A template can be above the canvas.
        let overallTop = Infinity;
        let overallBottom = -Infinity;
        for (const { style } of templateWidgetTdls) {
            overallTop = Math.min(style.top, overallTop);
            overallBottom = Math.max(style.top + style.height, overallBottom);
        }
        const overallHeight = overallBottom - overallTop;
        const dH = overallHeight + margin;

        // (2)
        const layers = this.templateLayers();
        const outerMacros = this.getAllMacros();
        const inherited = new Map(outerMacros.getArr().toReversed());
        // the rows of a Repeater inside this one have macros of their own, it fills them in for its templates
        const innerTemplateKeys = new Set(templateWidgetTdls.flatMap(({ type, widgetKeys }) => (type === "Repeater" ? widgetKeys : [])));
        for (const [ii, rowMacros] of this.getWidgetsMacros().entries()) {
            if (rowMacros.isEmpty()) {
                continue;
            }
            // "P = $(P)1" adds the 1 only once, not again in a display that the row opens
            const expandedRowMacros = this.expandRowMacros(rowMacros, outerMacros);
            const macros = Macros.fromMacros(expandedRowMacros, outerMacros);
            // BaseWidget.getAllMacros adds the Canvas itself. Carry only the local layers and avoid forwarding
            // the same literal row value again on every Open Display. Keep distinct same-name definitions in order.
            const overrides = expandedRowMacros.getArr().filter(([key, value], _, row) =>
                value.includes("$") || inherited.get(key) !== value || row.some(([k, v]) => k === key && v !== value));
            const localMacros = Macros.fromMacros(new Macros(overrides), this.getMacros());

            const rowTop = this.getStyle()["top"] + margin + dH * ii;
            const widgetTdls = structuredClone(templateWidgetTdls);
            renewWidgetKeys(widgetTdls);
            for (const [index, widgetTdl] of widgetTdls.entries()) {
                // the template can have several lines, for example a label and a field for each of two PVs
                widgetTdl["style"]["top"] = rowTop + (widgetTdl["style"]["top"] - overallTop);
                widgetTdl["groupNames"] = [];
                if (!innerTemplateKeys.has(templateWidgetTdls[index]["widgetKey"])) {
                    this.expandWidgetTdl(widgetTdl, expandedRowMacros, macros);
                }

                const widget = g_widgets1.createBaseWidget(widgetTdl as type_base_widget_tdl, false);
                // A PvTable or SeqGraph also uses its own macro list directly.
                const context = widgetTdl.type === "PvTable" || widgetTdl.type === "SeqGraph" ? macros : localMacros;
                widget.setMacros(Macros.fromMacros(context, widget.getMacros()));
                widget.setEmbeddedDisplayWidgetKey(this.getEmbeddedDisplayWidgetKey());
                // not the key in the TDL, an ErrorBox may have its own
                this.appendDynamicWidgetKey(widget.getWidgetKey());
                (layers.get(this.getTemplateWidgets()[index].getWidgetKey())![ii] ??= []).push(widget);
            }
        }
        this.placeRows(layers);

        // (3)
        for (const dynamicWidgetKey of this.getDynamicWidgetKeys()) {
            // The mode controller took its widget snapshot before these rows existed.
            const widget = g_widgets1.getBaseWidget(dynamicWidgetKey);
            try {
                widget?.jobsAsOperatingModeBegins();
            } catch (e) {
                Log.error(e);
            }
        }
    }

    /** Resolve a native alias chain in the row first. Only then supply outer values such as the P in P=$(P)1. */
    private expandRowMacros = (row: Macros, outer: Macros): Macros => {
        if (outer.isFromPhoebus()) {
            return row.expandValues(outer);
        }
        const entries = row.getArr();
        return new Macros(entries.map(([name, value], index) => {
            if (!value.includes("$")) return [name, value];
            const others = new Macros(entries.filter((_, i) => i !== index));
            return [name, outer.apply(others.apply(value))];
        }));
    };

    /**
     * Adjacent templates share a layer, in which the widgets of each row stay together. A foreground control separates layers.
     *
     * @returns for each template the rows of its layer, still empty
     */
    private templateLayers = (): Map<string, BaseWidget[][]> => {
        const templates = new Set(this.getTemplateWidgetKeys());
        const layers = new Map<string, BaseWidget[][]>();
        let layer: BaseWidget[][] | undefined;
        for (const key of g_widgets1.getBaseWidgets().keys()) {
            if (templates.has(key)) {
                layer ??= [];
                layers.set(key, layer);
            } else {
                layer = undefined;
            }
        }
        return layers;
    };

    /**
     * Move the newly appended widgets into the stack, keeping the slots used for saving. A widget that is over the templates
     * in the editor stays in front of the rows that it covers. All others are behind the rows: the editor does not show that
     * they would cover one.
     */
    private placeRows = (layers: Map<string, BaseWidget[][]>) => {
        const widgets = g_widgets1.getBaseWidgets();
        for (const key of this.getDynamicWidgetKeys()) {
            widgets.delete(key);
        }
        const original = [...widgets];
        widgets.clear();
        let waitingRows: BaseWidget[][] = [];
        const placeRow = (row: BaseWidget[]) => row.forEach(widget => widgets.set(widget.getWidgetKey(), widget));
        for (const [key, widget] of original) {
            if (widget !== undefined && widget !== this && !widget.isHidden() && overlaps(this, widget)) {
                const isCovered = (row: BaseWidget[]) => row.some(rowWidget => overlaps(rowWidget, widget));
                waitingRows.filter(isCovered).forEach(placeRow);
                waitingRows = waitingRows.filter(row => !isCovered(row));
            }
            widgets.set(key, widget);
            // the numbers of rows without macros are missing
            waitingRows.push(...(layers.get(key)?.splice(0) ?? []).filter(row => row !== undefined));
        }
        waitingRows.forEach(placeRow);
    };

    /**
     * Replace the macros in the properties that a widget does not expand itself.
     *
     * The channel names in rules are expanded in BaseWidget.processChannelNames().
     */
    private expandWidgetTdl = (widgetTdl: Record<string, any>, rowMacros: Macros, macros: Macros) => {
        // a property may be missing or a number, for example the value of a rule
        const expandValue = (value: unknown, context = macros) => {
            if (typeof value !== "string") {
                return value;
            }
            const expanded = BaseWidget.expandChannelName(value, context);
            // The widget will expand these fields at use time. Leave a literal dollar expression in its original
            // form so that an escaped macro, for example "\$(P)", cannot be interpreted a second time.
            return /\$[({]/.test(expanded) ? value : expanded;
        };
        const expand = (object: Record<string, any>, name: string) => {
            object[name] = expandValue(object[name]);
        };

        if (widgetTdl["type"] === "Label" || widgetTdl["type"] === "ActionButton") {
            expand(widgetTdl["text"], "text");
        }

        for (const rule of widgetTdl["rules"] ?? []) {
            expand(rule, "boolExpression");
            expand(rule, "propertyValue");
        }

        if (widgetTdl["type"] === "ActionButton") {
            for (const action of widgetTdl["actions"] ?? []) {
                expand(action, "label");
                if (action["type"] === "OpenDisplay") {
                    // the macros of the action come first, as for a button outside of a Repeater
                    const actionMacros = new Macros(action["externalMacros"] ?? []).expandValues(macros);
                    action["fileName"] = expandValue(action["fileName"] ?? "", Macros.fromMacros(actionMacros, macros));
                    // With inheritance, ActionButton already passes the row as part of its parent macros.
                    action["externalMacros"] = (action["useParentMacros"] ? actionMacros : Macros.fromMacros(actionMacros, rowMacros)).getArr();
                } else if (action["type"] === "WritePV") {
                    expand(action, "channelName");
                    expand(action, "channelValue");
                } else if (action["type"] === "ExecuteScript") {
                    expand(action, "fileName");
                } else if (action["type"] === "ExecuteCommand") {
                    expand(action, "command");
                } else if (action["type"] === "OpenWebPage") {
                    expand(action, "url");
                }
            }
        }

        widgetTdl["channelNames"] = (widgetTdl["channelNames"] ?? []).map((name: string) => expandValue(name));
    }

    /**
     * move the template widgets back, it is invoked in jobsAsEditingModeBegins() with
     * removeDynamicWidgets(), but they cannot be invoked together. 
     */
    restoreTemplateWidgets = () => {
        const templateWidgets = this.getTemplateWidgets().splice(0);
        for (const templateWidget of templateWidgets) {
            g_widgets1.getBaseWidgets().set(templateWidget.getWidgetKey(), templateWidget);
        }
        // run jobsAsEditingModeBegins() for the template widgets, a Group among them needs its members for that
        // the g_widgets1.getRoot().getWindowModeController().setMode() cannot capture the newly added widget
        for (const templateWidget of templateWidgets) {
            templateWidget.jobsAsEditingModeBegins();
            g_widgets1.addToForceUpdateWidgets(templateWidget.getWidgetKey());
        }
    }

    removeDynamicWidgets = (flush: boolean) => {
        for (const dynamicWidgetKey of this.getDynamicWidgetKeys()) {
            g_widgets1.removeBaseWidget(dynamicWidgetKey, false);
        }
        this.clearDynamicWidgetKeys();

        g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        if (flush) {
            g_flushWidgets();
        }
    }

    /**
     * callback function when this Repeater widget is removed
     *
     * In operating mode the slots of its template widgets are empty. Nobody can fill them again.
     */
    removeThisWidget = () => {
        this.removeDynamicWidgets(false);
        for (const templateWidget of this.getTemplateWidgets()) {
            g_widgets1.getBaseWidgets().delete(templateWidget.getWidgetKey());
            g_widgets1.removeFromForceUpdateWidgets(templateWidget.getWidgetKey());
        }
    }

    hide(flush: boolean) {
        super.hide(false);
        this.setMembersHidden(true);
        if (flush === true) {
            g_flushWidgets();
        }
    }

    unhide(flush: boolean) {
        super.unhide(false);
        this.setMembersHidden(false);
        if (flush === true) {
            g_flushWidgets();
        }
    }

    /**
     * Older versions hid the template widgets in operating mode, and a file that was saved then has them hidden.
     * Neither they nor the rows made from them would ever be visible.
     */
    private showHiddenTemplateWidgets = () => {
        const templateWidgets = this.getTemplateWidgetKeys().flatMap(widgetKey => g_widgets1.getBaseWidget(widgetKey) ?? []);
        if (!this.isHidden() && templateWidgets.length > 0 && templateWidgets.every(widget => widget.isHidden())) {
            this.setMembersHidden(false);
        }
    }

    /**
     * Hide or show the rows and the template widgets.
     *
     * A Repeater or Group of the same size and place is a template of this Repeater and contains it, too.
     */
    private setMembersHidden = (hidden: boolean) => {
        if (this._isSettingMembersHidden) {
            return;
        }
        this._isSettingMembersHidden = true;
        try {
            const widgetKeys = [...this.getDynamicWidgetKeys(), ...this.getTemplateWidgetKeys()];
            setWidgetsHidden(widgetKeys, hidden);
            // in operating mode the display does not know the template widgets
            for (const templateWidget of this.getTemplateWidgets()) {
                if (hidden) {
                    templateWidget.hide(false);
                } else {
                    templateWidget.unhide(false);
                }
            }
            if (!hidden) {
                Group.hideUnselectedItems(widgetKeys);
            }
        } finally {
            this._isSettingMembersHidden = false;
        }
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Repeater_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultRepeaterTdl.type);
        return structuredClone({
            ...defaultRepeaterTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Repeater.generateDefaultTdl;

    getTdlCopy(newKey: boolean) {
        const result = super.getTdlCopy(newKey);
        result["widgetKeys"] = structuredClone(this.getTemplateWidgetKeys());
        let widgetsMacros: type_macros_tdl[] = [];
        for (const widgetMacros of this.getWidgetsMacros()) {
            widgetsMacros.push(structuredClone(widgetMacros.getArr()));
        }
        result["widgetsMacros"] = widgetsMacros;
        return result;
    }

    // --------------------- getters and setters -------------------------

    getWidgetsMacros = () => {
        return this._widgetsMacros;
    }

    setWidgetsMacros = (widgetsMacros: Macros[]) => {
        this._widgetsMacros = widgetsMacros;
    }

    getTemplateWidgetKeys = () => {
        return this._templateWidgetKeys;
    }

    getTemplateWidgets = () => {
        return this._templateWidgets;
    }

    getDynamicWidgetKeys = () => {
        return this._dynamicWidgetKeys;
    }

    /** The keys of all rows, also of the rows of a Repeater inside a row. */
    getGeneratedWidgetKeys = (): string[] => {
        return this.getDynamicWidgetKeys().flatMap(widgetKey => {
            const widget = g_widgets1.getBaseWidget(widgetKey);
            return widget instanceof Repeater ? [widgetKey, ...widget.getGeneratedWidgetKeys()] : [widgetKey];
        });
    }

    setDynamicWidgetKeys = (newChildWidgetKeys: string[]) => {
        this._dynamicWidgetKeys = newChildWidgetKeys;
    }

    appendDynamicWidgetKey = (newWidgetKey: string) => {
        this.getDynamicWidgetKeys().push(newWidgetKey);
    }

    clearDynamicWidgetKeys = () => {
        this.setDynamicWidgetKeys([]);
    }

    getGroupName = () => {
        return this._groupName;
    }

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new RepeaterSidebar(this);
        }
    }
}
