import { SidebarActionItems } from "./SidebarActionItems";
import * as React from "react";
import { ActionButton } from "../../widgets/ActionButton/ActionButton";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { type_action_opendisplay_tdl } from "../../../common/types/type_widget_tdl";
import { ElementButton } from "../SharedElements/MacrosTable";
import { SidebarBlockBody, SidebarHorizontalLine } from "../SharedElements/SidebarBlocks";
import { SidebarActionCheckBox } from "./SidebarActionCheckBox";
import { SidebarItemButtons } from "./SidebarItemButtons";
import { SidebarItemMacros } from "./SidebarItemMacros";
import { SidebarItemTextInput } from "./SidebarItemTextInput";

export class SidebarActionOpenDisplayItem {
    _items: SidebarActionItems;
    _index: number;
    // show the file that the user selected in the dialog, assigned inside _Element
    _updateFromWidget: (newTdlFileName: string) => void = () => { };

    constructor(items: SidebarActionItems, index: number) {
        this._items = items;
        this._index = index;
    }

    _Element = () => {
        const [label, setLabel] = React.useState(this.getTdl()["label"]);
        const [fileName, setFileName] = React.useState(this.getTdl()["fileName"]);

        this._updateFromWidget = (newTdlFileName: string) => {
            this.getTdl()["fileName"] = newTdlFileName;

            setFileName(newTdlFileName);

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
                        whiteSpace: "nowrap",
                        overflow: "visible",
                        backgroundColor: "rgba(240,240,240,1)",
                    }}
                >
                    <div
                        style={{
                            display: "inline-flex",
                            width: "20%",
                            overflow: "visible",
                        }}
                    >
                        <b>{`#${this.getIndex()}`}</b>&nbsp;
                        <b
                            style={{
                                cursor: "pointer",
                            }}
                            onClick={() => {
                                // to get the file name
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
                        >{`Open Display`}</b>
                    </div>
                    <div
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                        }}
                    >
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
                    readableText="Open Display label"
                    name="item-label"
                    value={label}
                    setValue={setLabel}
                    getStoredValue={() => this.getTdl()["label"]}
                    updateValue={this.updateWidgetLabel}
                />
                <SidebarItemTextInput
                    items={this.getItems()}
                    title="File:"
                    readableText="Open Display file"
                    name="item-file-name"
                    value={fileName}
                    setValue={setFileName}
                    getStoredValue={() => this.getTdl()["fileName"]}
                    updateValue={this.updateWidgetFileName}
                />
                <SidebarItemMacros macros={this.getTdl()["externalMacros"]} />
                <SidebarActionCheckBox
                    widgetKey={this.getMainWidget().getWidgetKey()}
                    title="Use Parent Macros:"
                    getStoredValue={() => this.getTdl()["useParentMacros"]}
                    storeValue={(newValue) => { this.getTdl()["useParentMacros"] = newValue; }}
                />
                <this._ElementTryToOpen></this._ElementTryToOpen>
                <SidebarActionCheckBox
                    widgetKey={this.getMainWidget().getWidgetKey()}
                    title="Open in same window:"
                    getStoredValue={() => this.getTdl()["openInSameWindow"]}
                    storeValue={(newValue) => { this.getTdl()["openInSameWindow"] = newValue; }}
                />
                <SidebarHorizontalLine />
            </SidebarBlockBody>
        );
    };

    _ElementTryToOpen = () => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: 3,
                }}
            >
                <div>
                    Try to open:
                </div>
                <ElementButton
                    onClick={this.tryToOpen}
                >
                    <img
                        src={`${getBasePath()}/webpack/resources/webpages/open-link-symbol.svg`}
                        style={{
                            width: "60%",
                            height: "60%",
                        }}
                    ></img>
                </ElementButton>
            </div>
        )
    }

    /**
     * Open the display with the present file name and macros, similar to ActionButton.openDisplay(). <br>
     *
     * The macros are read here because editing the macros table does not render this item again.
     */
    private tryToOpen = () => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const { tdlFileName, macros } = this.getMainWidget().resolveDisplayFile(this.getTdl());

        displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
            tdlFileNames: [tdlFileName],
            mode: "editing",
            editable: true,
            macros: macros,
            currentTdlFolder: displayWindowClient.getTdlFolder(),
            windowId: displayWindowClient.getWindowId(),
        });
    };

    updateWidgetLabel = (event: React.SyntheticEvent | undefined, newLabel: string) => {
        this.getItems().updateActionText(event, this.getTdl(), "label", newLabel);
    };

    updateWidgetFileName = (event: React.SyntheticEvent | undefined, newFileName: string) => {
        this.getItems().updateActionText(event, this.getTdl(), "fileName", newFileName);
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
        return mainWidget.getActions()[this.getIndex()] as type_action_opendisplay_tdl;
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
