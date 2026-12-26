import { SidebarActionItems } from "./SidebarActionItems";
import * as React from "react";
import { ActionButton } from "../../widgets/ActionButton/ActionButton";
import { type_action_openwebpage_tdl } from "../../../common/types/type_widget_tdl";
import { SidebarBlockBody, SidebarHorizontalLine } from "../SharedElements/SidebarBlocks";
import { SidebarItemButtons } from "./SidebarItemButtons";
import { SidebarItemTextInput } from "./SidebarItemTextInput";

export class SidebarActionOpenWebpageItem {
    _items: SidebarActionItems;
    _index: number;

    constructor(items: SidebarActionItems, index: number) {
        this._items = items;
        this._index = index;
    }

    _Element = () => {
        const [label, setLabel] = React.useState(this.getTdl()["label"]);
        const [url, setUrl] = React.useState(this.getTdl()["url"]);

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
                    <b>{`#${this.getIndex()} Open Webpage`}</b>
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
                    readableText="Open Webpage label"
                    name="item-label"
                    value={label}
                    setValue={setLabel}
                    getStoredValue={() => this.getTdl()["label"]}
                    updateValue={this.updateWidgetLabel}
                />
                <SidebarItemTextInput
                    items={this.getItems()}
                    title="URL:"
                    readableText="Open Webpage URL"
                    name="item-url"
                    value={url}
                    setValue={setUrl}
                    getStoredValue={() => this.getTdl()["url"]}
                    updateValue={this.updateWidgetUrl}
                />
                <SidebarHorizontalLine />
            </SidebarBlockBody>
        );
    };

    updateWidgetLabel = (event: React.SyntheticEvent | undefined, newLabel: string) => {
        this.getItems().updateActionText(event, this.getTdl(), "label", newLabel);
    };

    updateWidgetUrl = (event: React.SyntheticEvent | undefined, newUrl: string) => {
        this.getItems().updateActionText(event, this.getTdl(), "url", newUrl);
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
        return mainWidget.getActions()[this.getIndex()] as type_action_openwebpage_tdl;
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
