import { SidebarActionItems } from "./SidebarActionItems";
import * as React from "react";
import { ActionButton } from "../../widgets/ActionButton/ActionButton";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { type_action_writepv_tdl } from "../../../common/types/type_widget_tdl";
import { SidebarBlockBody, SidebarHorizontalLine } from "../SharedElements/SidebarBlocks";
import { SidebarActionConfirmOnWrite } from "./SidebarActionConfirmOnWrite";
import { SidebarItemButtons } from "./SidebarItemButtons";
import { SidebarItemTextInput } from "./SidebarItemTextInput";

export class SidebarActionWritePvItem {
    _items: SidebarActionItems;
    _index: number;

    constructor(items: SidebarActionItems, index: number) {
        this._items = items;
        this._index = index;
    }

    _Element = () => {
        const [label, setLabel] = React.useState(this.getTdl()["label"]);
        const [channelName, setChannelName] = React.useState(this.getTdl()["channelName"]);
        const [channelValue, setChannelValue] = React.useState(`${this.getTdl()["channelValue"]}`);

        return (
            <SidebarBlockBody>
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        width: "100%",
                        justifyContent: "space-between",
                        alignItems: "center",
                        backgroundColor: "rgba(240,240,240,1)",
                    }}
                >
                    <b>{`#${this.getIndex()} Write PV`}</b>
                    <div>
                        <SidebarItemButtons
                            onMoveUp={(event) => this.getItems().updateWidgetMoveUpAction(event, this.getIndex())}
                            onMoveDown={(event) => this.getItems().updateWidgetMoveDownAction(event, this.getIndex())}
                            onRemove={(event) => this.getItems().updateWidgetRemoveAction(event, this.getIndex())}
                        />
                    </div>
                </div>
                <SidebarItemTextInput
                    items={this.getItems()}
                    title="Label:"
                    readableText="Write PV label"
                    name="item-label"
                    value={label}
                    setValue={setLabel}
                    getStoredValue={() => this.getTdl()["label"]}
                    updateValue={this.updateWidgetLabel}
                />
                <SidebarItemTextInput
                    items={this.getItems()}
                    title="Name:"
                    readableText="Write PV channel name"
                    name="item-channel-name"
                    value={channelName}
                    setValue={setChannelName}
                    getStoredValue={() => this.getTdl()["channelName"]}
                    updateValue={this.updateWidgetChannelName}
                />
                <SidebarItemTextInput
                    items={this.getItems()}
                    title="Value:"
                    readableText="Write PV channel value"
                    name="item-channel-value"
                    value={channelValue}
                    setValue={setChannelValue}
                    getStoredValue={() => `${this.getTdl()["channelValue"]}`}
                    updateValue={this.updateWidgetChannelValue}
                />
                <SidebarActionConfirmOnWrite items={this.getItems()} title="Confirm change:" getTdl={this.getTdl} />
                <SidebarHorizontalLine />
            </SidebarBlockBody>
        );
    };

    updateWidgetLabel = (event: React.SyntheticEvent | undefined, newLabel: string) => {
        this.getItems().updateActionText(event, this.getTdl(), "label", newLabel);
    };

    updateWidgetChannelName = (event: React.SyntheticEvent | undefined, newChannelName: string) => {
        this.getItems().updateActionText(event, this.getTdl(), "channelName", newChannelName);
    };

    updateWidgetChannelValue = (event: React.SyntheticEvent | undefined, newChannelValue: string) => {
        event?.preventDefault();

        // the value may be a number in the file
        if (newChannelValue === `${this.getTdl()["channelValue"]}`) {
            return;
        }
        // Each channel parses the text according to its native type.
        this.getTdl()["channelValue"] = newChannelValue;

        commitSidebarEdit(this.getMainWidget().getWidgetKey());
    };

    // --------------------------- getters -----------------------------

    getElement = () => {
        return <this._Element key={`${this.getTdl()["label"]}-${this.getIndex()}`}></this._Element>;
    };

    getMainWidget = () => {
        return this.getItems().getMainWidget() as ActionButton;
    };

    getTdl = () => {
        const mainWidget = this.getMainWidget();
        return mainWidget.getActions()[this.getIndex()] as type_action_writepv_tdl;
    };

    getIndex = () => {
        return this._index;
    };

    getItems = () => {
        return this._items;
    };

    setIndex = (newIndex: number) => {
        this._index = newIndex;
    };
}
