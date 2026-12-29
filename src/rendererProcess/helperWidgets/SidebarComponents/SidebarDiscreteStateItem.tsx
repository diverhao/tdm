import { SidebarDiscreteStateItems } from "./SidebarDiscreteStateItems";
import * as React from "react";
import { getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { Collapsible } from "../ColorPicker/Collapsible";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { ElementButton } from "../SharedElements/MacrosTable";
import { parseNumberField } from "../SharedElements/parseNumberField";
import { SidebarBlockBody } from "../SharedElements/SidebarBlocks";
import { moveEntry } from "./moveEntry";
import type { DiscreteStateWidget } from "../../widgets/WidgetCreator";
import { isPhoebusWidget } from "../../widgets/BaseWidget/phoebusState";
import { defaultFontSize } from "../../../common/GlobalVariables";

export class SidebarDiscreteStateItem {
    _items: SidebarDiscreteStateItems;
    _index: number;
    ElementInputLabel: SidebarDiscreteStateItems["_ElementInputLabel"];

    constructor(items: SidebarDiscreteStateItems, index: number) {
        this._items = items;
        this._index = index;
        this.ElementInputLabel = this.getItems()._ElementInputLabel;
    }

    _Element = () => {
        const mainWidget = this.getMainWidget();
        const [itemName, setItemName] = React.useState(mainWidget.getItemNames()[this.getIndex()]);
        const [itemValue, setItemValue] = React.useState(`${mainWidget.getItemValues()[this.getIndex()]}`);
        // true or undefined
        const useItemColor = (this.getItems().getMainWidget().getSidebar() as any).useItemColor;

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
                            justifyContent: "center",
                            alignItems: "center",
                            fontSize: defaultFontSize * 0.5,
                        }}
                    >
                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetMoveUpItem(event);
                            }}
                            style={{
                                fontSize: defaultFontSize * 1.25,
                            }}
                        >
                            &#8593;{" "}
                        </ElementButton>
                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetMoveDownItem(event);
                            }}
                            style={{
                                fontSize: defaultFontSize * 1.25,
                            }}
                        >
                            &#8595;{" "}
                        </ElementButton>
                        <ElementButton
                            onClick={(event) => {
                                this.updateWidgetRemoveItem(event);
                            }}
                        >
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                                style={{
                                    width: "60%",
                                    height: "60%",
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
                            readableText={"Item name"}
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
                            this.updateWidgetValue(event, this.readValue(itemValue));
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
                {/* color */}
                <div
                    style={{
                        display: useItemColor === true ? "inline-flex" : "none",
                        flexDirection: "row",
                        width: "100%",
                        justifyContent: "space-between",
                        alignItems: "center",
                    }}
                >
                    <Collapsible
                        rgbColorStr={`${mainWidget.getItemColors()[this.getIndex()]}`}
                        updateFromSidebar={(
                            event: React.SyntheticEvent | null | undefined,
                            _propertyName: string,
                            propertyValue: number | string | number[] | string[] | boolean | undefined
                        ) => {
                            this.updateWidgetColor(event, propertyValue);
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
        const oldVal = mainWidget.getItemNames()[this.getIndex()];
        if (propertyValue === oldVal) {
            return;
        } else {
            mainWidget.getItemNames()[this.getIndex()] = `${propertyValue}`;
        }

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    /**
     * A text stays a text, for example the name of a state or 001. But a plain number is always a number: only then the
     * widget finds the state of a PV with numbers, and changes a single bit.
     */
    private readValue = (input: string): string | number | undefined => {
        const mainWidget = this.getMainWidget();
        const stored = mainWidget.getItemValues()[this.getIndex()];
        const number = parseNumberField(input);
        // it writes the name of the item instead of a text, see findListedStates()
        const usesName = isPhoebusWidget(mainWidget) && mainWidget.getType() === "ComboBox";
        const isText = typeof stored === "string" && !usesName && input !== `${number}`;
        return isText || input === stored ? input : number;
    };

    updateWidgetValue = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const oldVal = mainWidget.getItemValues()[this.getIndex()];
        if (propertyValue === oldVal || !(typeof propertyValue === "string" || Number.isFinite(propertyValue))) {
            return;
        }
        const itemValues: (number | string)[] = mainWidget.getItemValues();
        itemValues[this.getIndex()] = propertyValue as number | string;

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetColor = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const newVal = GlobalMethods.rgbaArrayToRgbaStr(propertyValue as number[]);
        const oldVal = `${mainWidget.getItemColors()[this.getIndex()]}`;
        if (newVal === oldVal) {
            return;
        } else {
            mainWidget.getItemColors()[this.getIndex()] = newVal;
        }

        commitSidebarEdit(mainWidget.getWidgetKey(), false);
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
        moveEntry(mainWidget.getItemColors(), thisIndex, newIndex);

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
        // a two-state widget and an LED do not work with fewer than two items, the others need one
        const variableItems = (mainWidget.getSidebar() as any).variableItems;
        const minNumItems = variableItems === true && mainWidget.getType() !== "LEDMultiState" ? 1 : 2;
        if (mainWidget.getItemNames().length <= minNumItems) {
            return;
        }

        const thisIndex = this.getIndex();

        mainWidget.getItemNames().splice(thisIndex, 1);

        mainWidget.getItemValues().splice(thisIndex, 1);

        mainWidget.getItemColors().splice(thisIndex, 1);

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
        return this.getItems().getMainWidget() as DiscreteStateWidget;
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
