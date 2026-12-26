import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { CanvasSidebar } from "../Canvas/CanvasSidebar";
import { SidebarBlockBody, SidebarBlockTitle, sidebarFormStyle, sidebarInputStyle } from "../SharedElements/SidebarBlocks";

/**
 * Represents the script of the display in the sidebar.
 */
export class SidebarCanvasScript {
    _sidebar: CanvasSidebar;
    // assigned inside _Element
    _updateFromWidget: (newFileName: string) => void = () => { };
    _ElementInputLabel: CanvasSidebar["_ElementInputLabel"];

    constructor(sidebar: CanvasSidebar) {
        this._sidebar = sidebar;
        this._ElementInputLabel = this._sidebar._ElementInputLabel;
    }

    _Element = () => {
        const [script, setScript] = React.useState<string>(`${this.getMainWidget().getScript()}`);

        this._updateFromWidget = (newFileName: string) => {
            this.getMainWidget().setScript(newFileName);
            setScript(newFileName);

            commitSidebarEdit(this.getWidgetKey());
        };

        return (
            <>
                <SidebarBlockTitle>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "row",
                            justifyContent: "space-between",
                            width: "100%",
                            alignItems: "center",
                        }}
                    >
                        <b>Script</b>
                        <div style={{
                            display: "inline-flex",
                        }}>
                            <div
                                onClick={() => {
                                    // to edit the file
                                    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                                    const displayWindowId = displayWindowClient.getWindowId();
                                    g_widgets1.getUtilityWindows().openTextEditorWindow({
                                        displayWindowId: displayWindowId, // for showing the error message
                                        widgetKey: this.getWidgetKey(),
                                        fileName: this.getMainWidget().getScript(), // practically the only info that we need, because we are going to open it in a new window
                                        manualOpen: false,  // do not show dialog
                                        openNewWindow: true, // open in new TextEditor window
                                        fileContent: "",
                                    });
                                }}
                            >
                                <img
                                    src={`${getBasePath()}/webpack/resources/webpages/modify-symbol.svg`}
                                    style={{
                                        width: 20,
                                        height: 15,
                                        objectFit: "scale-down",
                                    }}
                                ></img>
                            </div>
                            <div
                                onClick={() => {
                                    // to get the file name
                                    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                                    const displayWindowId = displayWindowClient.getWindowId();
                                    displayWindowClient.getIpcManager().sendFromRendererProcess("select-a-file", {
                                        options: {
                                            displayWindowId: displayWindowId,
                                            widgetKey: this.getMainWidget().getWidgetKey(),
                                            filterType: "script",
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
                        </div>
                    </div>
                </SidebarBlockTitle>
                <SidebarBlockBody>
                    <form onSubmit={(event: React.FormEvent<HTMLFormElement>) => this.updateWidget(event, script)} style={sidebarFormStyle}>
                        <this._ElementInputLabel
                            value={`${script}`}
                            setValue={setScript}
                            readableText={"Script name"}
                            updater={(newValue: string) => this.updateWidget(undefined, newValue)}
                        >
                            Script:
                        </this._ElementInputLabel>
                        <input
                            style={sidebarInputStyle}
                            type="string"
                            name="script"
                            value={script}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                                const newVal = event.target.value;
                                setScript(newVal);
                            }}
                            // must use enter to change the value
                            onBlur={() => {
                                if (this.getMainWidget().getScript() !== script) {
                                    setScript(`${this.getMainWidget().getScript()}`);
                                }
                            }}
                        />
                    </form>
                </SidebarBlockBody>
            </>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        const oldVal = this.getMainWidget().getScript();
        if (propertyValue === oldVal) {
            return;
        } else {
            this.getMainWidget().setScript(`${propertyValue}`);
        }

        commitSidebarEdit(this.getWidgetKey());
    };

    // --------------------- getters ---------------------

    getElement = () => {
        return <this._Element></this._Element>;
    };

    getUpdateFromWidget = () => {
        return this._updateFromWidget;
    };

    getSidebar = () => {
        return this._sidebar;
    };

    getMainWidget = () => {
        return this.getSidebar().getMainWidget();
    };

    getWidgetKey = () => {
        return this.getMainWidget().getWidgetKey();
    };
}
