import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { GroupSidebar } from "./GroupSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { defaultGroupTdl, type_Group_tdl } from "../../../common/types/type_widget_tdl";
import { GroupItem } from "./GroupItem";
import { coversRotatedWidget, coversWidget } from "../coversWidget";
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
                        if (this.getItems().length === 1) {
                            // the files of a converter do not tell the widgets of a Group. On one tab this hides nothing.
                            this.updateCoverage();
                        } else {
                            // Selecting the frame must leave shared widgets on all tabs.
                            // A geometry edit refreshes membership as part of its history step.
                            this.shuffleWidgets();
                        }
                    }
                    this._handleMouseDown(event);
                    if (g_widgets1.isEditing()) {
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
                        overflowX: "clip",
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
                                        // All tabs must fit inside the strip, including their padding.
                                        paddingInline: `min(5px, ${25 / this.getItems().length}%)`,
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
     *
     * @param movedKeys The widgets that an edit has moved, resized or added. Then only widgets that were moved relative
     *                  to this Group are looked at. When the frame alone was changed the closed tabs keep their widgets:
     *                  it can be made smaller and larger again. Without a geometry edit,
     *                  a widget leaves only if a Group beside this one has it, too.
     */
    updateCoverage = (movedKeys?: ReadonlySet<string>) => {

        const frameMoved = movedKeys?.has(this.getWidgetKey());
        const itemsByKey = this.cleanUpItems();
        // most of the time no widget comes or goes, so these are found when the first one does
        let neighborKeys: Set<string> | undefined;
        const belongsToNeighbor = (widgetKey: string) => (neighborKeys ??= this.getWidgetKeysOfNeighbors()).has(widgetKey);
        // A widget that a Group beside this one shows with all its tabs moves together with that Group. A copy of such a Group
        // is pasted over the original, but none of them takes the widgets of the other one.
        const isSharedInNeighbor = (widget: BaseWidget) => movedKeys !== undefined && this.getNeighbors().some(group => group.getItems().length > 1
            && movedKeys.has(group.getWidgetKey()) === movedKeys.has(widget.getWidgetKey()) && coversRotatedWidget(group, widget));
        const newKeys: string[] = [];
        const oldKeys = new Set<string>();

        for (const widgetKey of movedKeys === undefined || frameMoved ? g_widgets1.getBaseWidgets().keys() : movedKeys) {
            const widget = g_widgets1.getBaseWidget(widgetKey);
            if (widget === undefined || widget === this || movedKeys?.has(widgetKey) === (frameMoved ?? false)) {
                continue;
            }
            const isMember = itemsByKey.has(widgetKey);

            if (isMember && !this.keepsWidget(widget)
                && (movedKeys === undefined ? belongsToNeighbor(widgetKey) : !(frameMoved && widget.isHidden()))) {
                // the widget belonged to this Group, but not anymore
                oldKeys.add(widgetKey);
                if (widget instanceof Group && !widget.getMemberKeys().has(this.getWidgetKey())) {
                    // The outer tab can list the inner Group's members directly, too.
                    // Once the frames separate only the inner tabs control these widgets.
                    for (const key of widget.getMemberKeys()) {
                        if (itemsByKey.has(key)) {
                            oldKeys.add(key);
                        }
                    }
                }
                g_widgets1.addToForceUpdateWidgets(widgetKey);
            } else if (!isMember && !widget.isHidden() && coversRotatedWidget(this, widget)) {
                // a hidden widget that does not belong to any item of this Group widget
                // must belong to a hidden item of this Group's parent Group
                if (!belongsToNeighbor(widgetKey) && !isSharedInNeighbor(widget)) {
                    newKeys.push(widgetKey);
                    g_widgets1.addToForceUpdateWidgets(widgetKey);
                }
            }
            // a widget that already belongs to an item stays there, hidden or not:
            // updateAppearance() shows or hides it
        }

        if (oldKeys.size > 0) {
            this.getItems().forEach(item => item.setWidgetKeys(item.getWidgetKeys().filter(widgetKey => !oldKeys.has(widgetKey))));
            this.showWidgetsThatLeave([...oldKeys]);
        }
        this.takeFromNeighbors(newKeys);
        this.getSelectedItem().getWidgetKeys().push(...newKeys);
        if (movedKeys === undefined || newKeys.length > 0) {
            this.shuffleWidgets();
        }
    };

    /**
     * Forget the widgets that were deleted, and keep every other one only in the first item that has it.
     *
     * @returns the item of each widget of this Group
     */
    private cleanUpItems = (): Map<string, GroupItem> => {
        const itemsByKey = new Map<string, GroupItem>();
        for (const item of this.getItems()) {
            item.setWidgetKeys(item.getWidgetKeys().filter(widgetKey => {
                if (itemsByKey.has(widgetKey) || g_widgets1.getBaseWidget(widgetKey) === undefined) {
                    return false;
                }
                itemsByKey.set(widgetKey, item);
                return true;
            }));
        }
        return itemsByKey;
    }

    /**
     * Whether a widget that is on a tab stays there. In a frame that is not rotated, it is enough that the widget
     * would be inside without its own rotation: a vertical text can be longer than the frame is high.
     */
    private keepsWidget = (widget: BaseWidget): boolean => {
        return coversRotatedWidget(this, widget)
            || (GlobalMethods.parseCSSAngle(this.getStyle().transform) === 0 && coversWidget(this, widget));
    }

    /**
     * The widgets of the Groups that lie only partly over this one, such as the original of a copy that was just pasted
     * beside it. They stay in their Group, only Groups inside of each other share their widgets.
     */
    private getWidgetKeysOfNeighbors = (): Set<string> => {
        const widgetKeys = new Set<string>();
        for (const group of this.getNeighbors()) {
            for (const widgetKey of group.getMemberKeys()) {
                const widget = g_widgets1.getBaseWidget(widgetKey);
                if (widget !== undefined && group.keepsWidget(widget)) {
                    widgetKeys.add(widgetKey);
                }
            }
        }
        return widgetKeys;
    }

    /** The Groups that are neither inside this one nor around it. */
    private getNeighbors = (): Group[] => {
        return [...g_widgets1.getWidgets2().values()].filter((group): group is Group =>
            group instanceof Group && !coversRotatedWidget(group, this) && !coversRotatedWidget(this, group));
    }

    /**
     * A Group beside this one that was made smaller still has the widgets of its closed tabs, also those outside of its
     * frame. The ones that this Group takes must not disappear any more with a tab of the other Group.
     */
    private takeFromNeighbors = (widgetKeys: string[]) => {
        if (widgetKeys.length === 0) {
            return;
        }
        const takenKeys = new Set(widgetKeys);
        for (const group of this.getNeighbors()) {
            group.getItems().forEach(item => item.setWidgetKeys(item.getWidgetKeys().filter(widgetKey => !takenKeys.has(widgetKey))));
        }
    }

    /** The widgets that do not belong to this Group anymore become visible, but not those on a closed tab of another Group. */
    private showWidgetsThatLeave = (widgetKeys: string[]) => {
        const keysOnClosedTabs = new Set<string>();
        for (const key of g_widgets1.getBaseWidgets().keys()) {
            const group = g_widgets1.getBaseWidget(key);
            if (group instanceof Group && group !== this) {
                const closedItems = group.getItems().filter(item => item !== group.getSelectedItem());
                group.getMemberKeys(closedItems).forEach(widgetKey => keysOnClosedTabs.add(widgetKey));
            }
        }
        const shownKeys = widgetKeys.filter(widgetKey => !keysOnClosedTabs.has(widgetKey));
        setWidgetsHidden(shownKeys, false);
        Group.hideUnselectedItems(shownKeys);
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

    /** The members, and the widgets inside the frame that are shown with every tab because they belong to none. */
    getWidgetKeysInFrame = (): Set<string> => {
        const widgetKeys = this.getMemberKeys();
        if (this.getItems().length === 1) {
            return widgetKeys;
        }
        let neighbors: Group[] | undefined;
        for (const widgetKey of g_widgets1.getBaseWidgets().keys()) {
            // also a selected one
            const widget = g_widgets1.getBaseWidget(widgetKey);
            if (widget === undefined || widget === this || widgetKeys.has(widgetKey) || widget.isHidden() || !coversRotatedWidget(this, widget)
                || (widget instanceof Group && widget.getMemberKeys().has(this.getWidgetKey()))) {
                continue;
            }
            neighbors ??= this.getNeighbors();
            if (!neighbors.some(group => coversRotatedWidget(group, widget))) {
                widgetKeys.add(widgetKey);
            }
        }
        return widgetKeys;
    }

    /** The members of all tabs are selected and moved together with this Group widget. */
    selectChildWidgets = () => {
        for (const widgetKey of this.getWidgetKeysInFrame()) {
            g_widgets1.getBaseWidget(widgetKey)?.simpleSelect(false);
        }
    }

    deselectChildWidgets = () => {
        for (const widgetKey of this.getWidgetKeysInFrame()) {
            g_widgets1.getBaseWidget(widgetKey)?.simpleDeselect(false);
        }
    }

    /** The members follow the frame at once: the sidebar and the context menu show what is selected. */
    selectOnMouseDown(doFlush: boolean = true, shiftKeyIsDown: boolean = false) {
        const wasSelected = this.isSelected();
        super.selectOnMouseDown(false, shiftKeyIsDown);
        if (this.isSelected()) {
            this.selectChildWidgets();
        } else if (wasSelected) {
            // Shift + click has taken this Group out of the selection
            this.deselectChildWidgets();
        }
        g_widgets1.updateSidebar(doFlush);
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
     * (1) remove all the widgets, also those on the hidden tabs of a Group in this item, but not the ones that were
     *     moved out of this Group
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
        const isCovered = (widgetKey: string) => {
            const widget = g_widgets1.getBaseWidget(widgetKey);
            return widget !== undefined && this.keepsWidget(widget);
        };
        this.showWidgetsThatLeave(item.getWidgetKeys().filter(widgetKey => !isCovered(widgetKey)));
        for (const widgetKey of [...this.getMemberKeys([item])].filter(isCovered)) {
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
     *  (1) show all its included widgets, but not those that another Group hides
     *
     *  (2) remove this Group widget's group from the widgets
     */
    removeThisWidget = () => {
        const widgetKeys = this.getItems().flatMap(item => item.getWidgetKeys());
        // (1)
        this.showWidgetsThatLeave(widgetKeys);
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
