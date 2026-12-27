import { SidebarComponent } from "./SidebarComponent";
import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { ElementButton } from "../SharedElements/MacrosTable";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { ActionButton } from "../../widgets/ActionButton/ActionButton";
import { type_action_tdl } from "../../../common/types/type_widget_tdl";
import { moveEntry } from "./moveEntry";
import { SidebarActionOpenDisplayItem } from "./SidebarActionOpenDisplayItem";
import { SidebarActionWritePvItem } from "./SidebarActionWritePvItem";
import { SidebarActionOpenWebpageItem } from "./SidebarActionOpenWebpageItem";
import { SidebarActionExecuteCommandItem } from "./SidebarActionExecuteCommandItem";
import { ActionButtonSidebar } from "../../widgets/ActionButton/ActionButtonSidebar";
import { SidebarActionCloseDisplayWindowItem } from "./SidebarActionCloseDisplayWindowItem";

type type_member = SidebarActionOpenDisplayItem | SidebarActionWritePvItem | SidebarActionOpenWebpageItem | SidebarActionExecuteCommandItem | SidebarActionCloseDisplayWindowItem;

/** The names in the list of actions that can be added. They differ from the types in the TDL. */
type type_newAction = "OpenDisplay" | "ExecuteCommand" | "OpenWebpage" | "WritePV" | "CloseDisplayWindow";

const createActionTdl = (type: type_newAction): type_action_tdl => {
    switch (type) {
        case "OpenDisplay":
            return {
                type: "OpenDisplay",
                label: "Open Display",
                fileName: "",
                externalMacros: [],
                useParentMacros: false,
                openInSameWindow: false,
            };
        case "WritePV":
            return {
                type: "WritePV",
                label: "Write PV",
                // a number that nobody has chosen could reach a device
                channelName: "",
                channelValue: "",
                confirmOnWrite: false,
                confirmOnWriteUsePassword: false,
                confirmOnWritePassword: "",
            };
        case "OpenWebpage":
            return {
                type: "OpenWebPage",
                label: "Open Webpage",
                url: "https://www.google.com",
            };
        case "ExecuteCommand":
            return {
                type: "ExecuteCommand",
                label: "Execute Command",
                command: "pwd",
                confirmOnWrite: false,
                confirmOnWriteUsePassword: false,
                confirmOnWritePassword: "",
            };
        case "CloseDisplayWindow":
            return {
                type: "CloseDisplayWindow",
                label: "Close Window",
                quitTDM: false,
            };
    }
};

export class SidebarActionItems extends SidebarComponent {
    /** One entry for each action of the widget, `undefined` for an action that has no editor, such as ExecuteScript. */
    _members: (type_member | undefined)[];
    _forceUpdate: any;

    constructor(sidebar: BaseWidgetSidebar) {
        super(sidebar);
        const mainWidget = this.getMainWidget() as ActionButton;
        this._members = mainWidget.getActions().map((actionTdl, index) => this.createMember(actionTdl.type, index));
    }

    private createMember = (type: string, index: number): type_member | undefined => {
        switch (type) {
            case "OpenDisplay":
                return new SidebarActionOpenDisplayItem(this, index);
            case "WritePV":
                return new SidebarActionWritePvItem(this, index);
            case "OpenWebPage":
                return new SidebarActionOpenWebpageItem(this, index);
            case "ExecuteCommand":
                return new SidebarActionExecuteCommandItem(this, index);
            case "CloseDisplayWindow":
                return new SidebarActionCloseDisplayWindowItem(this, index);
            default:
                return undefined;
        }
    };

    _Element = () => {
        const [, forceUpdate] = React.useState({});

        const [createAction, setCreateAction] = React.useState<type_newAction>("OpenDisplay");

        this._forceUpdate = () => {
            forceUpdate({});
        };

        this._updateFromWidget = (propertyValue: string) => {
            const sidebar = this.getSidebar() as ActionButtonSidebar;
            const beingUpdatedItemIndex = sidebar.beingUpdatedItemIndex;
            const member = this.getMembers()[beingUpdatedItemIndex];
            if (member instanceof SidebarActionOpenDisplayItem) {
                member._updateFromWidget(propertyValue);
            }
        }

        return (
            <>
                <this._BlockTitle>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "row",
                            justifyContent: "space-between",
                            width: "100%",
                        }}
                    >
                        <b>Actions {`(${this.getMembers().length})`}</b>
                    </div>
                </this._BlockTitle>
                <this._BlockBody>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                        }}
                    >
                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetAppendItem(event, createAction);
                            }}
                        >
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/add-symbol.svg`}
                                style={{
                                    width: "60%",
                                    height: "60%",
                                }}
                            ></img>
                        </ElementButton>

                        <select
                            style={{
                                width: "74%"
                            }}
                            defaultValue={"OpenDisplay"}
                            onChange={(event) => {
                                event?.preventDefault();
                                setCreateAction(event.target.value as type_newAction);
                            }}
                        >
                            <option value="OpenDisplay"> Open Display</option>
                            <option value="ExecuteCommand"> Execute Command</option>
                            <option value="OpenWebpage"> Open Webpage</option>
                            <option value="WritePV"> Write PV</option>
                            <option value="CloseDisplayWindow"> Close Window</option>
                        </select>
                    </div>
                    <this._HorizontalLine></this._HorizontalLine>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "column",
                            position: "relative",
                        }}
                    >
                        {this.getMembers().map((member) => {
                            return member?.getElement();
                        })}
                    </div>
                </this._BlockBody>
            </>
        );
    };

    _BlockTitle = this.getSidebar()._BlockTitle;

    updateWidgetAppendItem = (event: React.SyntheticEvent | null | undefined, type: type_newAction) => {
        if (event) {
            event.preventDefault();
        }
        const mainWidget = this.getMainWidget() as ActionButton;
        const actionTdl = createActionTdl(type);
        mainWidget.getActions().push(actionTdl);
        this.getMembers().push(this.createMember(actionTdl.type, mainWidget.getActions().length - 1));

        this._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetRemoveAction = (event: React.SyntheticEvent | null | undefined, thisIndex: number) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget() as ActionButton;

        mainWidget.getActions().splice(thisIndex, 1);

        this.getMembers().splice(thisIndex, 1);

        for (let indexTmp = thisIndex; indexTmp < mainWidget.getActions().length; indexTmp++) {
            this.getMembers()[indexTmp]?.setIndex(indexTmp);
        }

        g_widgets1.updateSidebar(true);

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetMoveUpAction = (event: React.SyntheticEvent | null | undefined, thisIndex: number) => {
        event?.preventDefault();
        if (thisIndex > 0) {
            this.moveAction(thisIndex, thisIndex - 1);
        }
    };

    updateWidgetMoveDownAction = (event: React.SyntheticEvent | null | undefined, thisIndex: number) => {
        event?.preventDefault();
        if (thisIndex < this.getMembers().length - 1) {
            this.moveAction(thisIndex, thisIndex + 1);
        }
    };

    /** Change places with the action above or below. */
    private moveAction = (thisIndex: number, newIndex: number) => {
        const mainWidget = this.getMainWidget() as ActionButton;
        moveEntry(mainWidget.getActions(), thisIndex, newIndex);

        this.getMembers()[thisIndex]?.setIndex(newIndex);
        this.getMembers()[newIndex]?.setIndex(thisIndex);
        moveEntry(this.getMembers(), thisIndex, newIndex);

        this._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    /** Store a text of an action, for example its label. */
    updateActionText = <K extends string>(event: React.SyntheticEvent | null | undefined, actionTdl: Record<K, string>, propertyName: K, newText: string) => {
        event?.preventDefault();
        if (actionTdl[propertyName] === newText) {
            return;
        }
        actionTdl[propertyName] = newText;
        commitSidebarEdit(this.getWidgetKey());
    };

    // no need to update widget from this sidebar component
    updateWidget = () => { };

    getMembers = () => {
        return this._members;
    };
}
