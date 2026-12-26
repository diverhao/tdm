import { SidebarComponent } from "./SidebarComponent";
import * as React from "react";
import { SidebarGroupItem } from "./SidebarGroupItem";
import { Group } from "../../widgets/Group/Group";
import { getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { ElementButton } from "../SharedElements/MacrosTable";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { GroupItem } from "../../widgets/Group/GroupItem";

export class SidebarGroupItems extends SidebarComponent {
    _members: SidebarGroupItem[] = [];
    _forceUpdate: any;

    constructor(sidebar: BaseWidgetSidebar) {
        super(sidebar);
        const mainWidget = this.getMainWidget() as Group;
        for (let ii = 0; ii < mainWidget.getItems().length; ii++) {
            this._members.push(new SidebarGroupItem(this, ii));
        }
    }

    _Element = () => {
        const [, forceUpdate] = React.useState({});

        this._forceUpdate = () => {
            forceUpdate({});
        };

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
                        <b>Items {`(${this.getMembers().length})`}</b>

                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetAppendItem(event);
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
                    </div>
                </this._BlockTitle>
                <this._BlockBody>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "column",
                            position: "relative",
                        }}
                    >
                        {this.getMembers().map((member: SidebarGroupItem) => {
                            return member.getElement();
                        })}
                    </div>
                </this._BlockBody>
            </>
        );
    };

    _BlockTitle = this.getSidebar()._BlockTitle;

    updateWidgetAppendItem = (event: React.SyntheticEvent | null | undefined) => {
        if (event) {
            event.preventDefault();
        }
        const mainWidget = this.getMainWidget();
        if (!(mainWidget instanceof Group)) {
            return;
        }

        const newIndex = mainWidget.getItems().length;

        const newItemTdl = {
            name: `item-${newIndex}`,
            backgroundColor: `rgba(0,0,0,0)`,
            widgetKeys: [],
        };

        const newItem = new GroupItem(newItemTdl);
        mainWidget.getItems().push(newItem);
        mainWidget.getSelectedItem().hideWidgets(false);
        mainWidget.setSelectedItem(newItem);
        mainWidget.updateCoverage();
        mainWidget.updateAppearance();

        this.getMembers().push(new SidebarGroupItem(this, newIndex));

        this._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    // no need to update widget from this sidebar component
    updateWidget = () => { };

    getMembers = () => {
        return this._members;
    };
}
