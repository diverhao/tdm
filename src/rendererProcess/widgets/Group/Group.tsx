import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { GroupSidebar } from "./GroupSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { defaultGroupTdl, type_Group_tdl } from "../../../common/types/type_widget_tdl";
import { GroupItem } from "./GroupItem";
import { coversWidget } from "../coversWidget";
import { setWidgetsHidden } from "../setWidgetsHidden";
import { rendererWindowState } from "../../windows/DisplayWindow/WindowState";
import { v4 as uuidv4 } from "uuid";

export class Group extends BaseWidget {

    private _items: GroupItem[] = [];
    private _selectedItem: GroupItem;
    private _isUpdatingAppearance = false;
    private _groupKey: string = `group_widget_group_${uuidv4()}`;

    constructor(widgetTdl: type_Group_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        for (const itemTdl of widgetTdl["items"]) {
            this._items.push(new GroupItem(itemTdl));
        }

        if (this._items.length === 0) {
            this._items.push(new GroupItem({ name: "Group1", backgroundColor: "rgba(255,255,255,1)", widgetKeys: [] }))
        }
        this._selectedItem = this._items[0];

        for (let ii = this.getGroupNames().length - 1; ii >= 0; ii--) {
            if (this.getGroupNames()[ii].startsWith("group_widget_group_")) {
                this.getGroupNames().splice(ii, 1);
            }
        }
        // the last name is the outermost group, so the group that the user made with other widgets stays there
        this.getGroupNames().unshift(this.getGroupKey());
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

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div
                    style={
                        this.getElementBodyRawStyle()
                    }
                >
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementArea = (): React.JSX.Element => {
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const whiteSpace = allText.wrapWord ? "pre-line" : "nowrap";
        const justifyContent = allText.horizontalAlign;
        const alignItems = allText.verticalAlign;
        const fontFamily = allStyle.fontFamily;
        const fontSize = allStyle.fontSize;
        const fontStyle = allStyle.fontStyle;
        const fontWeight = allStyle.fontWeight;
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
                onMouseDown={(event: any) => {
                    if (g_widgets1.isEditing()) {
                        this.updateCoverage();
                    }
                    this.updateAppearance();
                    const wasSelected = this.isSelected();
                    this._handleMouseDown(event);
                    if (g_widgets1.isEditing()) {
                        if (this.isSelected()) {
                            this.selectChildWidgets();
                        } else if (wasSelected) {
                            // Shift + click has taken this Group out of the selection
                            this.deselectChildWidgets();
                            g_widgets1.updateSidebar(false);
                        }
                        g_flushWidgets();
                    }
                }}
                onDoubleClick={this._handleMouseDoubleClick}

            >
                <this._ElementGroup></this._ElementGroup>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    _ElementGroup = () => {

        const allStyle = this.getAllStyle();
        const item = this.getSelectedItem();
        const borderColor = allStyle["color"];
        const backgroundColor = item.getBackgroundColor();
        const height = allStyle["height"];
        const fontSize = allStyle["fontSize"];
        const containerHeight = height - fontSize / 2;
        const labelHeight = fontSize;

        return (
            <div
                style={{
                    display: "inline-flex",
                    width: "100%",
                    height: "100%",
                    alignItems: "flex-end",
                    justifyContent: "center",
                    backgroundColor: backgroundColor,
                }}
            >
                {/* border lines */}
                <div
                    style={{
                        width: "100%",
                        height: containerHeight,
                        boxSizing: "border-box",
                        borderBottom: `solid 1px ${borderColor}`,
                        borderLeft: `solid 1px ${borderColor}`,
                        borderRight: `solid 1px ${borderColor}`,
                    }}
                >
                </div>
                {/* label area */}
                <div
                    style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        display: "inline-flex",
                        margin: 0,
                        padding: 0,
                        justifyContent: "flex-start",
                        alignItems: "center",
                        height: labelHeight,
                        width: "100%",
                        lineHeight: `${labelHeight}px`
                    }}
                >
                    {this.getItems().map((item: GroupItem) => {
                        const itemName = BaseWidget.expandChannelName(item.getName(), this.getAllMacros());
                        let textDecoration = "none";
                        if (this.getSelectedItem() === item && this.getItems().length > 1) {
                            textDecoration = "underline";
                        }

                        return (
                            <React.Fragment key={item.getGroupKey()}>
                                {/* beginning horizontal line */}
                                <div
                                    style={{
                                        height: 1,
                                        width: 10,
                                        // the lines give way before the names do
                                        flexShrink: 1000,
                                        backgroundColor: borderColor,
                                    }}
                                >
                                </div>
                                <div
                                    style={{
                                        display: "inline-flex",
                                        justifyContent: "flex-start",
                                        alignItems: "flex-start",
                                        height: labelHeight,
                                        lineHeight: `${labelHeight}px`, // must be a string
                                        margin: 0,
                                        paddingLeft: 5,
                                        paddingRight: 5,
                                        whiteSpace: "nowrap",
                                        // if there is not enough space for all names, their ends are cut off
                                        minWidth: 0,
                                        overflowX: "clip",
                                        textDecorationLine: textDecoration,
                                        textDecorationStyle: "solid",
                                        textDecorationColor: "#0b63ce",
                                        textDecorationThickness: 2,
                                        textUnderlineOffset: labelHeight / 4,
                                    }}
                                    onMouseDown={(event: React.MouseEvent<HTMLDivElement>) => {
                                        // the other buttons do the same as elsewhere on this widget, and a new widget
                                        // can be drawn from here, too
                                        if (event.button !== 0 || g_widgets1.getRendererWindowStatus() === rendererWindowState.creatingWidget) {
                                            return;
                                        }
                                        event.stopPropagation();
                                        g_widgets1.getRoot().getDisplayWindowClient().getContextMenu().hideElement();
                                        this.getSelectedItem().hideWidgets(false);
                                        if (g_widgets1.isEditing()) {
                                            this.updateCoverage();
                                        }
                                        this.setSelectedItem(item);
                                        this.updateAppearance();
                                        if (g_widgets1.isEditing() && !this.isSelected()) {
                                            this.deselectWidgetsOnClosedTabs();
                                        }
                                        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
                                        g_widgets1.updateSidebar(true);
                                        g_flushWidgets();
                                    }}
                                >
                                    {itemName}
                                </div>
                            </React.Fragment>
                        )
                    })}
                    <div
                        style={{
                            flex: 1,
                            minWidth: 0,
                            height: 1,
                            backgroundColor: borderColor,
                        }}
                    />

                </div>

            </div >
        )
    }

    // -------------------- members ----------------

    /**
     * go over all widgets in the display, determine the inclusion of them into this Group widget
     * it modifies
     *  - the widgetKeys of the item in this Group widget
     *  - the groupNames array of the widget
     * 
     * The visibility (appearance) of the widget is related to the inclusion in the Group item. 
     * This method does not update the appearance of widget.
     * 
     * if a widget is within this Group widget's boundary, then 
     *  - if this widget is already included in one item of this Group widget, then include this widget again
     *    the purpose is to update the random group number
     *  - if this widget is not included in an item of this Group widget, include it to the currently selected item,
     *    but not if it belongs to a Group that lies only partly over this one
     * 
     * if a widget is outside this Group widget's boundary, then
     *  - if this widget is not included in any item of this Group widget, then do nothing
     *  - if this widget is included in an item of this Group widget, then exclude (remove) it from this item
     */
    updateCoverage = () => {

        const selectedItem = this.getSelectedItem();
        const widgetKeysOfNeighbors = this.getWidgetKeysOfNeighbors();

        // if the widget does not exist, remove it from item.widgetKeys
        for (const item of this.getItems()) {
            item.cleanWidgetKeys();
        }

        const widgets = g_widgets1.getWidgets2().values();

        for (const widget of widgets) {
            if (!(widget instanceof BaseWidget)) {
                continue;
            }

            if (widget === this) {
                continue;
            }

            const widgetKey = widget.getWidgetKey();

            if (!coversWidget(this, widget)) {
                if (this.belongToThisGroupWidget(widgetKey)) {
                    // if the widget belonged to this Group, but not anymore
                    // remove and unhide it
                    this.excludeWidget(widget);
                    widget.unhide(false);
                }
            } else {
                // the widget is inside the Group boundary
                this.cleanUpWidgetKey(widgetKey);
                const item = this.getItemOfWidgetKey(widgetKey);
                const widgetIsHidden = widget.isHidden();
                if (item === undefined) {
                    // the widget did not belong to any item
                    if (widgetIsHidden === false && !widgetKeysOfNeighbors.has(widgetKey)) {
                        // the widget did not belong to this Group
                        // and the widget is not hidden, 
                        // then include this widget to the currently selected item
                        // the 2nd condition is to prevent a hidden widget from being included

                        // explictly exclude the widget from every item
                        this.excludeWidget(widget);
                        // then include it to the currently selected item
                        this.includeWidget(selectedItem, widget);
                    }
                    // a hidden widget that does not belong to any item of this Group widget
                    // must belong to a hidden item of this Group's parent Group
                }
                // a widget that already belongs to an item stays there, hidden or not:
                // updateAppearance() shows or hides it
            }
        }
        this.shuffleWidgets();
    };

    /**
     * The widgets of the Groups that lie only partly over this one, such as the original of a copy that was just pasted
     * beside it. They stay in their Group, only Groups inside of each other share their widgets.
     */
    private getWidgetKeysOfNeighbors = (): Set<string> => {
        const widgetKeys = new Set<string>();
        for (const group of g_widgets1.getWidgets2().values()) {
            if (!(group instanceof Group) || coversWidget(group, this) || coversWidget(this, group)) {
                continue;
            }
            for (const widgetKey of group.getMemberKeys()) {
                const widget = g_widgets1.getBaseWidget(widgetKey);
                if (widget !== undefined && coversWidget(group, widget)) {
                    widgetKeys.add(widgetKey);
                }
            }
        }
        return widgetKeys;
    }

    /**
     * a widgetKey can only stay inside one item, unconditionally remove excessive 
     * inclusion of this widgetKey from other items
     * 
     * After this method, it is gauranteed that the widgetKey is in one and only one item
     * 
     */
    cleanUpWidgetKey = (widgetKey: string) => {
        let count = 0;
        for (const item of this.getItems()) {
            if (item.getWidgetKeys().includes(widgetKey)) {
                const widgetKeys = item.getWidgetKeys();
                if (count === 1) {
                    for (let ii = widgetKeys.length - 1; ii >= 0; ii--) {
                        if (widgetKeys[ii] === widgetKey) {
                            widgetKeys.splice(ii, 1);
                        }
                    }
                } else {
                    count++;
                }
            }
        }
    }

    getItemOfWidgetKey = (widgetKey: string): GroupItem | undefined => {
        for (const item of this.getItems()) {
            if (item.getWidgetKeys().includes(widgetKey)) {
                return item;
            }
        }
        return undefined;
    }

    /**
     * if the widgetKey belongs to any of the item in this Group widget
     */
    belongToThisGroupWidget = (widgetKey: string) => {
        return this.getItemOfWidgetKey(widgetKey) !== undefined;
    }

    includeWidget = (item: GroupItem, widget: BaseWidget) => {
        const widgetKey = widget.getWidgetKey();
        if (!item.getWidgetKeys().includes(widgetKey)) {
            item.getWidgetKeys().push(widgetKey);
        }
        g_widgets1.addToForceUpdateWidgets(widgetKey);
    }

    /**
     * remove the widget from every item of this Group
     */
    excludeWidget = (widget: BaseWidget) => {
        const widgetKey = widget.getWidgetKey();
        for (const item of this.getItems()) {
            const index = item.getWidgetKeys().indexOf(widgetKey);
            if (index > -1) {
                item.getWidgetKeys().splice(index, 1);
            }
        }
        g_widgets1.addToForceUpdateWidgets(widgetKey);
    }

    /**
     * The keys of all widgets on the given tabs, and on all tabs of the Groups among them.
     *
     * Groups on top of each other contain each other, so every widget is looked at once.
     */
    getMemberKeys = (items: GroupItem[] = this.getItems()): Set<string> => {
        const memberKeys = new Set<string>();
        const collect = (items: GroupItem[]) => {
            for (const widgetKey of items.flatMap(item => item.getWidgetKeys())) {
                if (widgetKey === this.getWidgetKey() || memberKeys.has(widgetKey)) {
                    continue;
                }
                memberKeys.add(widgetKey);
                const widget = g_widgets1.getBaseWidget(widgetKey);
                if (widget instanceof Group) {
                    collect(widget.getItems());
                }
            }
        };
        collect(items);
        return memberKeys;
    }

    /** The members of all tabs are selected and moved together with this Group widget. */
    selectChildWidgets = () => {
        for (const widgetKey of this.getMemberKeys()) {
            g_widgets1.getBaseWidget(widgetKey)?.simpleSelect(false);
        }
    }

    deselectChildWidgets = () => {
        for (const widgetKey of this.getMemberKeys()) {
            g_widgets1.getBaseWidget(widgetKey)?.simpleDeselect(false);
        }
    }

    /**
     * The user does not see the widgets on the closed tabs, so the next key must not move or delete them. A group that
     * the user made with widgets that are still visible stays together.
     */
    private deselectWidgetsOnClosedTabs = () => {
        const selectedWidgets = [...g_widgets1.getGroupSelection2().getWidgets().values()];
        const visibleGroupNames = new Set(selectedWidgets.filter(widget => !widget.isHidden()).flatMap(widget => widget.getTopGroupName() ?? []));
        for (const widgetKey of this.getMemberKeys(this.getItems().filter(item => item !== this.getSelectedItem()))) {
            const widget = g_widgets1.getBaseWidget(widgetKey);
            const groupName = widget?.getTopGroupName();
            if (groupName === undefined || !visibleGroupNames.has(groupName)) {
                widget?.simpleDeselect(false);
            }
        }
    }

    deselectOnMouseUp() {
        super.deselectOnMouseUp();
        this.deselectChildWidgets();
    }

    // -------------------- items ----------------

    /**
     * remove an item
     * 
     * (1) remove all the widgets, also those on the hidden tabs of a Group in this item
     * 
     * (2) remove this item
     * 
     * (3) select next item
     * 
     * (4) update coverage and appearance
     */
    removeItem = (index: number) => {
        if (this.getItems().length <= 1) {
            return;
        }
        const item = this.getItems()[index];
        if (item === undefined) {
            return;
        }
        // (1)
        for (const widgetKey of this.getMemberKeys([item])) {
            g_widgets1.removeBaseWidget(widgetKey, false);
        }
        // (2)
        this.getItems().splice(index, 1);
        const sidebar = this.getSidebar();
        if (sidebar instanceof GroupSidebar) {
            const sidebarMembers = sidebar.getSidebarGroupItems().getMembers();
            sidebarMembers.splice(index, 1);
            // the members find their item by its index
            sidebarMembers.forEach((member, ii) => member.setIndex(ii));
        }
        // (3)
        if (this.getItems()[index] !== undefined) {
            this.setSelectedItem(this.getItems()[index]);
        } else {
            this.setSelectedItem(this.getItems()[0]);
        }
        // (4)
        this.updateCoverage();
        this.updateAppearance();
    }

    moveItem = (item: GroupItem, newIndex: number) => {
        const items = this.getItems();
        if (newIndex > items.length - 1 || newIndex < 0) {
            return;
        }

        const oldIndex = items.indexOf(item);
        if (oldIndex === newIndex || oldIndex === -1) {
            return;
        }

        items.splice(oldIndex, 1);
        items.splice(newIndex, 0, item);

        this.setSelectedItem(item);
        this.updateCoverage();
        this.updateAppearance();
    }

    // -------------------- hide, show and order of the members ----------------

    /**
     * Show the widgets of the selected item and hide those of the other items, also for the
     * Groups inside this Group.
     *
     * A widget that is hidden by one Group stays hidden, whatever the other Groups say. A Group is
     * looked at once as visible and once as hidden, because Groups on top of each other contain each other.
     */
    updateAppearance = (flush: boolean = true) => {
        // a Repeater of the same size and place is a member, but this Group is its template: it hides and shows this Group
        if (this._isUpdatingAppearance) {
            return;
        }
        const isHidden = this.isHidden();
        const shown = new Set<string>();
        const hidden = new Set<string>();
        const collect = (group: Group, groupIsHidden: boolean) => {
            for (const item of group.getItems()) {
                const itemIsHidden = groupIsHidden || item !== group.getSelectedItem();
                const widgetKeys = itemIsHidden ? hidden : shown;
                for (const widgetKey of item.getWidgetKeys()) {
                    if (widgetKey === this.getWidgetKey() || widgetKeys.has(widgetKey)) {
                        continue;
                    }
                    widgetKeys.add(widgetKey);
                    const widget = g_widgets1.getBaseWidget(widgetKey);
                    if (widget instanceof Group) {
                        collect(widget, itemIsHidden);
                    }
                }
            }
        };
        collect(this, isHidden);

        for (const widgetKey of hidden) {
            shown.delete(widgetKey);
        }
        this._isUpdatingAppearance = true;
        try {
            setWidgetsHidden(shown, false);
            setWidgetsHidden(hidden, true);
        } finally {
            this._isUpdatingAppearance = false;
            if (this.isHidden() !== isHidden) {
                setWidgetsHidden([this.getWidgetKey()], isHidden);
            }
        }
        if (flush) {
            g_flushWidgets();
        }
    }

    /**
     * After all widgets of a container were shown, hide those on the unselected tabs of the Groups among them again.
     */
    static hideUnselectedItems = (widgetKeys: Iterable<string>) => {
        for (const widgetKey of widgetKeys) {
            const widget = g_widgets1.getBaseWidget(widgetKey);
            if (widget instanceof Group) {
                widget.updateAppearance(false);
            }
        }
    }

    /**
     * move the current Group widget behind any of its child widget, and child Group's children
     *
     * Groups on top of each other contain each other: a Group is not moved behind one that it
     * was reached from, and every Group is handled once.
     */
    shuffleWidgets = (parents: Group[] = [], visited: Set<Group> = new Set()) => {
        visited.add(this);
        const parentWidgetKeys = parents.map(parent => parent.getWidgetKey());
        const childWidgetKeys = new Set(this.getItems().flatMap(item => item.getWidgetKeys()));
        for (const widgetKey of [this.getWidgetKey(), ...parentWidgetKeys]) {
            childWidgetKeys.delete(widgetKey);
        }

        for (const childWidgetKey of childWidgetKeys) {
            const widget = g_widgets1.getBaseWidget(childWidgetKey);
            if (widget instanceof Group && !visited.has(widget)) {
                widget.shuffleWidgets([...parents, this], visited);
            }
        }

        const widgets = g_widgets1.getBaseWidgets();
        for (const widgetKey of widgets.keys()) {
            if (widgetKey === this.getWidgetKey()) {
                // already behind all of them
                return;
            }
            if (childWidgetKeys.has(widgetKey)) {
                GlobalMethods.moveMapKeyBefore(widgets, this.getWidgetKey(), widgetKey);
                return;
            }
        }
    }

    /**
     * callback function when this Group widget is removed
     * 
     *  (1) show all its included widgets, but not the unselected items of a Group among them
     * 
     *  (2) remove this Group widget's group from the widgets
     */
    removeThisWidget = () => {
        const widgetKeys = this.getItems().flatMap(item => item.getWidgetKeys());
        // (1)
        setWidgetsHidden(widgetKeys, false);
        Group.hideUnselectedItems(widgetKeys);
        // (2)
        for (const widgetKey of widgetKeys) {
            const groupNames = g_widgets1.getBaseWidget(widgetKey)?.getGroupNames() ?? [];
            for (let ii = groupNames.length - 1; ii >= 0; ii--) {
                if (groupNames[ii].startsWith("group_widget_group_")) {
                    groupNames.splice(ii, 1);
                }
            }
        }
    }

    // --------------------- getters and setters -------------------------

    getItems = () => {
        return this._items;
    }

    getSelectedItem = () => {
        return this._selectedItem;
    }

    setSelectedItem = (item: GroupItem) => {
        this._selectedItem = item;
    }

    getGroupKey = () => {
        return this._groupKey;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Group_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultGroupTdl.type);
        return structuredClone({
            ...defaultGroupTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Group.generateDefaultTdl;

    // override
    getTdlCopy(newKey: boolean) {
        const result = super.getTdlCopy(newKey);
        result["items"] = [];
        for (const item of this.getItems()) {
            result["items"].push(structuredClone(item.generateTdl()));
        }
        return result;
    }

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new GroupSidebar(this);
        }
    }

    // -------------------- editing and operating mode ----------------

    jobsAsEditingModeBegins() {
        this.updateAppearance(false);
        super.jobsAsEditingModeBegins();
    }

    jobsAsOperatingModeBegins(): void {
        this.updateAppearance(false);
        super.jobsAsOperatingModeBegins()
    }
}
