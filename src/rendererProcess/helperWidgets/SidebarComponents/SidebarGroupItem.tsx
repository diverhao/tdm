import { SidebarGroupItems } from "./SidebarGroupItems";
import * as React from "react";
import { Group } from "../../widgets/Group/Group";
import { getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { Collapsible } from "../ColorPicker/Collapsible";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { ElementButton } from "../SharedElements/MacrosTable";
import { SidebarBlockBody } from "../SharedElements/SidebarBlocks";

export class SidebarGroupItem {
    _items: SidebarGroupItems;
    _index: number;
    ElementInputLabel: SidebarGroupItems["_ElementInputLabel"];

    constructor(items: SidebarGroupItems, index: number) {
        this._items = items;
        this._index = index;
        this.ElementInputLabel = this.getItems()._ElementInputLabel;
    }

    _Element = () => {
        const mainWidget = this.getMainWidget();
        const [itemName, setItemName] = React.useState(mainWidget.getItems()[this.getIndex()].getName());

        return (
            <SidebarBlockBody>
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        width: "100%",
                        justifyContent: "space-between",
                        alignItems: "center",
                    }}
                >
                    <b>{`# ${this.getIndex()}`}</b>
                    <div>
                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetMoveUpItem(event);
                            }}
                        >
                            &#11105;{" "}
                        </ElementButton>
                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetMoveDownItem(event);
                            }}
                        >
                            &#11107;{" "}
                        </ElementButton>
                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetRemoveItem(event);
                            }}
                        >
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                                style={{
                                    width: "50%",
                                    height: "50%",
                                }}
                            ></img>
                        </ElementButton>
                    </div>
                </div>

                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        width: "100%",
                        justifyContent: "space-between",
                        alignItems: "center",
                    }}
                >
                    <form
                        onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                            this.updateWidgetName(event, itemName);
                        }}
                        style={{ ...this.getFormStyle() }}
                    >
                        <this.ElementInputLabel
                            value={itemName}
                            setValue={setItemName}
                            readableText={"Group name"}
                            updater={(newValue: string) => { this.updateWidgetName(undefined, newValue) }}
                        >
                            Name:
                        </this.ElementInputLabel>

                        <input
                            style={{ ...this.getInputStyle(), color: mainWidget.getText()["useChannelItems"] ? "rgba(175, 175, 175, 1)" : "inherit" }}
                            type="string"
                            name="item-name"
                            value={itemName}
                            readOnly={mainWidget.getText()["useChannelItems"] === true ? true : false}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                                const newVal = event.target.value;
                                setItemName(newVal);
                            }}
                            // must use enter to change the value
                            onBlur={() => {
                                const item = mainWidget.getItems()[this.getIndex()];
                                const orig = item.getName();
                                if (orig !== itemName) {
                                    setItemName(orig);
                                }
                            }}
                        />
                    </form>
                </div>
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        width: "100%",
                        justifyContent: "space-between",
                        alignItems: "center",
                    }}
                >
                    <Collapsible
                        rgbColorStr={`${mainWidget.getItems()[this.getIndex()].getBackgroundColor()}`}
                        updateFromSidebar={(
                            event: React.SyntheticEvent | null | undefined,
                            _propertyName: string,
                            propertyValue: number | string | number[] | string[] | boolean | undefined
                        ) => {
                            this.updateWidgetBackgroundColor(event, propertyValue);
                        }}
                        title={"Color"}
                        eventName={"item-color"}
                    />
                </div>
            </SidebarBlockBody>
        );
    };

    updateWidgetName = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const oldVal = mainWidget.getItems()[this.getIndex()].getName();
        if (propertyValue === oldVal) {
            return;
        } else {
            mainWidget.getItems()[this.getIndex()].setName(`${propertyValue}`);
        }

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetBackgroundColor = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const newVal = GlobalMethods.rgbaArrayToRgbaStr(propertyValue as number[]);
        const oldVal = `${mainWidget.getItems()[this.getIndex()].getBackgroundColor()}`;
        if (newVal === oldVal) {
            return;
        } else {
            mainWidget.getItems()[this.getIndex()].setBackgroundColor(newVal);
        }

        commitSidebarEdit(mainWidget.getWidgetKey(), false);
    };

    updateWidgetMoveUpItem = (event: React.SyntheticEvent | null | undefined) => {
        if (event) {
            event.preventDefault();
        }
        const mainWidget = this.getMainWidget();

        if (this.getIndex() === 0) {
            return;
        }

        const newIndex = this.getIndex() - 1;
        const item = mainWidget.getItems()[this.getIndex()];
        mainWidget.moveItem(item, newIndex);

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetMoveDownItem = (event: React.SyntheticEvent | null | undefined) => {
        if (event) {
            event.preventDefault();
        }
        const mainWidget = this.getMainWidget();

        if (this.getIndex() === mainWidget.getItems().length - 1) {
            return;
        }

        const newIndex = this.getIndex() + 1;
        const item = mainWidget.getItems()[this.getIndex()];
        mainWidget.moveItem(item, newIndex);

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetRemoveItem = (event: React.SyntheticEvent | null | undefined) => {
        if (event) {
            event.preventDefault();
        }
        const mainWidget = this.getMainWidget();
        // a Group keeps its last item
        if (!(mainWidget instanceof Group) || mainWidget.getItems().length <= 1) {
            return;
        }

        mainWidget.removeItem(this.getIndex());

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    // --------------------------- getters -----------------------------

    getElement = () => {
        const mainWidget = this.getMainWidget();
        return <this._Element key={`${mainWidget.getItems()[this.getIndex()].getName()}-${this.getIndex()}`}></this._Element>;
    };

    getMainWidget = () => {
        return this.getItems().getMainWidget() as Group;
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

    getFormStyle = () => {
        return this.getItems().getFormStyle();
    };

    getInputStyle = () => {
        return this.getItems().getInputStyle();
    };
}
