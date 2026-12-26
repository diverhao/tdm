import { SidebarEmbeddedDisplayItems } from "./SidebarEmbeddedDisplayItems";
import * as React from "react";
import { EmbeddedDisplay } from "../../widgets/EmbeddedDisplay/EmbeddedDisplay";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { ElementButton } from "../SharedElements/MacrosTable";
import { SidebarBlockBody } from "../SharedElements/SidebarBlocks";
import { moveEntry } from "./moveEntry";
import { SidebarItemButtons } from "./SidebarItemButtons";
import { SidebarItemMacros } from "./SidebarItemMacros";
import { SidebarItemTextInput } from "./SidebarItemTextInput";

export class SidebarEmbeddedDisplayItem {
    _items: SidebarEmbeddedDisplayItems;
    _index: number;
    // show the file that the user selected in the dialog, assigned inside _Element
    _updateFromWidget: (newTdlFileName: string) => void = () => { };

    constructor(items: SidebarEmbeddedDisplayItems, index: number) {
        this._items = items;
        this._index = index;
    }

    _Element = () => {
        const currentDisplay = this.getDisplay();
        const [itemName, setItemName] = React.useState(currentDisplay?.name ?? "");
        const [tdlFileName, setTdlFileName] = React.useState(`${currentDisplay?.tdlFileName ?? ""}`);

        this._updateFromWidget = (newTdlFileName: string) => {
            const display = this.getDisplay();
            if (display === undefined) {
                return;
            }
            display.tdlFileName = newTdlFileName;
            setTdlFileName(newTdlFileName);

            commitSidebarEdit(this.getMainWidget().getWidgetKey());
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
                    <div style={{
                        display: "inline-flex",
                        justifyContent: "center",
                        alignItems: "center",
                    }}>
                        {!this.isValidDisplayFile(tdlFileName) ? null :
                            <ElementButton
                                onClick={() => {
                                    const mainWidget = this.getMainWidget();
                                    mainWidget.openChildTdlFile(this.getIndex());
                                }}
                            >
                                <img
                                    src={`${getBasePath()}/webpack/resources/webpages/view-file-symbol.svg`}
                                    style={{
                                        width: "75%",
                                        height: "75%",
                                    }}
                                ></img>
                            </ElementButton>
                        }

                        <ElementButton
                            onClick={() => {
                                const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                                const displayWindowId = displayWindowClient.getWindowId();
                                displayWindowClient.getIpcManager().sendFromRendererProcess("select-a-file", {
                                    options: {
                                        displayWindowId: displayWindowId,
                                        widgetKey: this.getMainWidget().getWidgetKey(),
                                        itemIndex: this.getIndex(),
                                        filterType: "tdl",
                                    }
                                });
                            }}
                        >
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/open-file-symbol.svg`}
                                style={{
                                    width: "75%",
                                    height: "75%",
                                }}
                            ></img>
                        </ElementButton>

                        <SidebarItemButtons
                            onMoveUp={this.updateWidgetMoveUpItem}
                            onMoveDown={this.updateWidgetMoveDownItem}
                            onRemove={this.updateWidgetRemoveItem}
                        />
                    </div>
                </div>
                <SidebarItemTextInput
                    items={this.getItems()}
                    title="Name:"
                    readableText="Embedded Display name"
                    name="item-name"
                    value={itemName}
                    setValue={setItemName}
                    getStoredValue={() => this.getDisplay()?.name ?? ""}
                    updateValue={this.updateWidgetName}
                />
                <SidebarItemTextInput
                    items={this.getItems()}
                    title="File:"
                    readableText="Embedded Display file"
                    name="tdl-file-name"
                    value={tdlFileName}
                    setValue={setTdlFileName}
                    getStoredValue={() => `${this.getDisplay()?.tdlFileName ?? ""}`}
                    updateValue={this.updateWidgetTdlFileName}
                />
                {this.getDisplay()?.isWebpage === true ? null : <SidebarItemMacros macros={this.getDisplay()?.macros ?? []} />}
                <div>&nbsp;</div>
            </SidebarBlockBody>
        );
    };

    isValidDisplayFile = (tdlFileName: string) => {
        return tdlFileName.endsWith(".edl") || tdlFileName.endsWith(".tdl") || tdlFileName.endsWith(".bob");
    }

    updateWidgetName = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const display = this.getDisplay();
        if (display === undefined) {
            return;
        }
        const oldVal = display.name;
        if (propertyValue === oldVal) {
            return;
        } else {
            display.name = `${propertyValue}`;
        }

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetTdlFileName = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined) => {
        if (event) {
            event.preventDefault();
        }

        const mainWidget = this.getMainWidget();
        const display = this.getDisplay();
        if (display === undefined) {
            return;
        }
        const oldVal = `${display.tdlFileName}`;
        if (propertyValue === oldVal) {
            return;
        } else {
            display.tdlFileName = `${propertyValue}`;
        }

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
        if (this.getIndex() < this.getMainWidget().getDisplays().length - 1) {
            this.moveItem(this.getIndex() + 1);
        }
    };

    /** Change places with the item above or below. */
    private moveItem = (newIndex: number) => {
        const mainWidget = this.getMainWidget();
        const thisIndex = this.getIndex();

        moveEntry(mainWidget.getDisplays(), thisIndex, newIndex);

        const members = this.getItems().getMembers();
        members[thisIndex].setIndex(newIndex);
        members[newIndex].setIndex(thisIndex);
        moveEntry(members, thisIndex, newIndex);

        if (thisIndex === mainWidget.getSelectedTab()) {
            mainWidget.setSelectedTab(newIndex);
        } else if (newIndex === mainWidget.getSelectedTab()) {
            mainWidget.setSelectedTab(thisIndex);
        }

        this.getItems()._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    updateWidgetRemoveItem = (event: React.SyntheticEvent | null | undefined) => {
        if (event) {
            event.preventDefault();
        }
        const mainWidget = this.getMainWidget();
        if (mainWidget.getDisplays().length <= 1 && mainWidget.getWidgetKey().includes("EmbeddedDisplay")) {
            return;
        }

        const thisIndex = this.getIndex();

        mainWidget.getDisplays().splice(thisIndex, 1);
        this.getItems().getMembers().splice(thisIndex, 1);

        for (let ii = thisIndex; ii < mainWidget.getDisplays().length; ii++) {
            const item = this.getItems().getMembers()[ii];
            item.setIndex(ii);
        }

        mainWidget.setSelectedTab(0);

        this.getItems()._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    };

    // --------------------------- getters -----------------------------

    getElement = () => {
        const mainWidget = this.getMainWidget();
        return <this._Element key={`${mainWidget.getDisplay(this.getIndex())?.name ?? ""}-${this.getIndex()}`}></this._Element>;
    };

    getMainWidget = () => {
        return this.getItems().getMainWidget() as EmbeddedDisplay;
    };

    getDisplay = () => {
        return this.getMainWidget().getDisplay(this.getIndex());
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
