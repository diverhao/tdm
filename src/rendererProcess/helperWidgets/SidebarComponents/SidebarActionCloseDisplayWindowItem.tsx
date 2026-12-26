import { SidebarActionItems } from "./SidebarActionItems";
import * as React from "react";
import { ActionButton } from "../../widgets/ActionButton/ActionButton";
import { type_action_closedisplaywindow } from "../../../common/types/type_widget_tdl";
import { SidebarBlockBody, SidebarHorizontalLine } from "../SharedElements/SidebarBlocks";
import { SidebarActionCheckBox } from "./SidebarActionCheckBox";
import { SidebarItemButtons } from "./SidebarItemButtons";
import { SidebarItemTextInput } from "./SidebarItemTextInput";

export class SidebarActionCloseDisplayWindowItem {
    _items: SidebarActionItems;
    _index: number;

    constructor(items: SidebarActionItems, index: number) {
        this._items = items;
        this._index = index;
    }

    _Element = () => {
        const [label, setLabel] = React.useState(this.getTdl()["label"]);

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
                    <b>{`#${this.getIndex()} Close Window`}</b>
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
                    name="item-label"
                    value={label}
                    setValue={setLabel}
                    getStoredValue={() => this.getTdl()["label"]}
                    updateValue={this.updateWidgetLabel}
                />
                <SidebarActionCheckBox
                    widgetKey={this.getMainWidget().getWidgetKey()}
                    title="Quit TDM:"
                    getStoredValue={() => this.getTdl()["quitTDM"]}
                    storeValue={(newValue) => { this.getTdl()["quitTDM"] = newValue; }}
                />
                <SidebarHorizontalLine />
            </SidebarBlockBody>
        );
    };

    updateWidgetLabel = (event: React.SyntheticEvent | undefined, newLabel: string) => {
        this.getItems().updateActionText(event, this.getTdl(), "label", newLabel);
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
        return mainWidget.getActions()[this.getIndex()] as type_action_closedisplaywindow;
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
