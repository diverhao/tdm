import { SidebarSymbolItems } from "./SidebarSymbolItems";
import * as React from "react";
import { Symbol } from "../../widgets/Symbol/Symbol";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarBlockBody } from "../SharedElements/SidebarBlocks";
import { moveEntry } from "./moveEntry";
import { SidebarItemButtons } from "./SidebarItemButtons";

export class SidebarSymbolItem {
    _items: SidebarSymbolItems;
    _index: number;
    ElementInputLabel: SidebarSymbolItems["_ElementInputLabel"];
    // show the picture that the user selected in the file dialog, assigned inside _Element
    _updateFromWidget: (newFileName: string) => void = () => { };

    constructor(items: SidebarSymbolItems, index: number) {
        this._items = items;
        this._index = index;
        this.ElementInputLabel = this.getItems()._ElementInputLabel;
    }

    _Element = () => {
        const mainWidget = this.getMainWidget();
        const [itemName, setItemName] = React.useState(mainWidget.getItemNames()[this.getIndex()]);
        const [itemValue, setItemValue] = React.useState(`${mainWidget.getItemValues()[this.getIndex()]}`);

        this._updateFromWidget = (newFileName: string) => {
            mainWidget.getItemNames()[this.getIndex()] = newFileName;
            setItemName(newFileName);

            commitSidebarEdit(mainWidget.getWidgetKey());
        };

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
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "row",
                            justifyContent: "center",
                            alignItems: "center",
                        }}
                    >
                        {/* select image from gallery */}
                        <div
                            onClick={() => {
                                const mainWidget = this.getMainWidget();
                                const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient()
                                const symbolGallery = displayWindowClient.getSymbolGallery();
                                // the picture of this item, not the fallback picture of the widget
                                const fileName = mainWidget.resolveFileName(mainWidget.getItemNames()[this.getIndex()] ?? "");
                                symbolGallery.createElement(
                                    // callback function when we click Select button
                                    (_symbolName: string, symbolContent: string) => {
                                        this.updateWidgetName(undefined, symbolContent);
                                    },
                                    mainWidget.getWidgetKey(),
                                    fileName,
                                )
                            }}
                            style={{
                                display: "inline-flex",
                                flexDirection: "row",
                                justifyContent: "center",
                                alignItems: "center",
                            }}
                        >
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/gallery.svg`}
                                style={{
                                    width: 20,
                                    height: 15,
                                    objectFit: "scale-down",
                                }}
                            ></img>
                        </div>

                        {/* select image from file */}
                        <div
                            style={{
                                display: "inline-flex",
                                flexDirection: "row",
                                justifyContent: "center",
                                alignItems: "center",
                            }}
                            onClick={() => {
                                // get the file name
                                const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                                const displayWindowId = displayWindowClient.getWindowId();
                                displayWindowClient.getIpcManager().sendFromRendererProcess("select-a-file", {
                                    options: {
                                        displayWindowId: displayWindowId,
                                        widgetKey: this.getMainWidget().getWidgetKey(),
                                        filterType: "picture",
                                        itemIndex: this.getIndex(),
                                    }
                                });
                            }}
                        >
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/open-file-symbol.svg`}
                                style={{
                                    width: 20,
                                    height: 15,
                                    objectFit: "scale-down",
                                }}
                            ></img>
                        </div>

                        <SidebarItemButtons
                            onMoveUp={this.updateWidgetMoveUpItem}
                            onMoveDown={this.updateWidgetMoveDownItem}
                            onRemove={this.updateWidgetRemoveItem}
                        />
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
                            readableText={"Symbol item name"}
                            updater={(newValue: string) => { this.updateWidgetName(undefined, newValue) }}
                        >
                            Name:
                        </this.ElementInputLabel>
                        <input
                            style={{ ...this.getInputStyle() }}
                            type="string"
                            name="item-name"
                            value={itemName}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                                const newVal = event.target.value;
                                setItemName(newVal);
                            }}
                            // must use enter to change the value
                            onBlur={() => {
                                const orig = mainWidget.getItemNames()[this.getIndex()];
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
                    <form
                        onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                            this.updateWidgetValue(event, itemValue);
                            // show the stored value, the typed text may not be a number
                            setItemValue(`${mainWidget.getItemValues()[this.getIndex()]}`);
                        }}
                        style={{ ...this.getFormStyle() }}
                    >
                        <div>Value:</div>
                        <input
                            style={{ ...this.getInputStyle(), color: mainWidget.getText()["useChannelItems"] ? "rgba(175, 175, 175, 1)" : "inherit" }}
                            type="string"
                            name="item-value"
                            value={itemValue}
                            readOnly={mainWidget.getText()["useChannelItems"] === true ? true : false}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                                const newVal = event.target.value;
                                setItemValue(newVal);
                            }}
                            // must use enter to change the value
                            onBlur={() => {
                                const orig = `${mainWidget.getItemValues()[this.getIndex()]}`;
                                if (orig !== itemValue) {
                                    setItemValue(orig);
                                }
                            }}
                        />
                    </form>
                </div>
            </SidebarBlockBody>
        );
    };

    updateWidgetName = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const oldVal = mainWidget.getItemNames()[this.getIndex()];
        if (propertyValue === oldVal) {
            return;
        } else {
            mainWidget.getItemNames()[this.getIndex()] = `${propertyValue}`;
        }

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetValue = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const oldVal = mainWidget.getItemValues()[this.getIndex()];
        const newVal = parseFloat(`${propertyValue}`);
        if (!Number.isFinite(newVal) || newVal === oldVal) {
            return;
        }
        mainWidget.getItemValues()[this.getIndex()] = newVal;

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetMoveUpItem = (event: React.SyntheticEvent | null | undefined) => {
        event?.preventDefault();
        if (this.getIndex() > 0) {
            this.moveItem(this.getIndex() - 1);
        }
    };

    updateWidgetMoveDownItem = (event: React.SyntheticEvent | null | undefined) => {
        event?.preventDefault();
        if (this.getIndex() < this.getMainWidget().getItemNames().length - 1) {
            this.moveItem(this.getIndex() + 1);
        }
    };

    /** Change places with the item above or below. */
    private moveItem = (newIndex: number) => {
        const mainWidget = this.getMainWidget();
        const thisIndex = this.getIndex();

        moveEntry(mainWidget.getItemNames(), thisIndex, newIndex);
        moveEntry(mainWidget.getItemValues(), thisIndex, newIndex);

        const members = this.getItems().getMembers();
        members[thisIndex].setIndex(newIndex);
        members[newIndex].setIndex(thisIndex);
        moveEntry(members, thisIndex, newIndex);

        this.getItems()._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetRemoveItem = (event: React.SyntheticEvent | null | undefined) => {
        if (event) {
            event.preventDefault();
        }
        const mainWidget = this.getMainWidget();
        if (mainWidget.getItemNames().length <= 1 && mainWidget.getWidgetKey().includes("Symbol")) {
            return;
        }

        const thisIndex = this.getIndex();

        mainWidget.getItemNames().splice(thisIndex, 1);

        mainWidget.getItemValues().splice(thisIndex, 1);

        this.getItems().getMembers().splice(thisIndex, 1);
        for (let ii = thisIndex; ii < mainWidget.getItemNames().length; ii++) {
            const item = this.getItems().getMembers()[ii];
            item.setIndex(ii);
        }

        this.getItems()._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    // --------------------------- getters -----------------------------

    getElement = () => {
        const mainWidget = this.getMainWidget();
        return <this._Element key={`${mainWidget.getItemNames()[this.getIndex()]}-${this.getIndex()}`}></this._Element>;
    };

    getMainWidget = () => {
        return this.getItems().getMainWidget() as Symbol;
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
