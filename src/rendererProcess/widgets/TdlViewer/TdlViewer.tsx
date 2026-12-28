import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { copyText } from "../../global/copyText";
import { highlightCode } from "../../global/highlightCode";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { ElementRectangleButton, ElementRectangleButtonDefaultBackgroundColor } from "../../helperWidgets/SharedElements/RectangleButton";
import { defaultTdlViewerTdl, type_macro_tdl, type_macros_tdl, type_TdlViewer_tdl } from "../../../common/types/type_widget_tdl";

export class TdlViewer extends BaseWidget {
    constructor(widgetTdl: type_TdlViewer_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        this.setAllStyle({ ...this.getStyle(), ...this.getRulesStyle() });
        this.setAllText({ ...this.getText(), ...this.getRulesText() });

        // must do it for every widget
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });

        return (
            <ErrorBoundary style={{ ...this.getStyle(), boxSizing: "border-box" }} widgetKey={this.getWidgetKey()}>
                <>
                    <this._ElementBody></this._ElementBody>
                </>
            </ErrorBoundary>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div
                style={{ ...this.getElementBodyRawStyle() }}
            >
                <this._ElementArea></this._ElementArea>
            </div>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const [selection, setSelection] = React.useState<"macros" | "script" | "tdl-file-contents">("tdl-file-contents");
        React.useEffect(highlightCode, []);
        return (
            <div
                style={{
                    boxSizing: "border-box",
                    padding: 40,
                    display: "flex",
                    flexDirection: "column",
                }}
            >
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                }}
                >
                    <ElementRectangleButton
                        defaultBackgroundColor={selection === "tdl-file-contents" ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                        marginRight={10}
                        handleClick={
                            () => {
                                setSelection("tdl-file-contents");
                            }
                        }
                    >
                        TDL File
                    </ElementRectangleButton>
                    <ElementRectangleButton
                        defaultBackgroundColor={selection === "macros" ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                        marginRight={10}
                        handleClick={
                            () => {
                                setSelection("macros");
                            }
                        }
                    >
                        Macros
                    </ElementRectangleButton>
                    <ElementRectangleButton
                        defaultBackgroundColor={selection === "script" ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                        marginRight={10}
                        handleClick={
                            () => {
                                setSelection("script");
                            }
                        }
                    >
                        Script
                    </ElementRectangleButton>
                </div>
                <this._ElementMacros show={selection === "macros"}></this._ElementMacros>
                <this._ElementScript show={selection === "script"}></this._ElementScript>
                <this._ElementTdlFileContents show={selection === "tdl-file-contents"}></this._ElementTdlFileContents>
            </div >
        );
    };

    _ElementTdlFileContents = ({ show }: { show: boolean }) => {
        return (
            <div style={{
                display: show === true ? "inline-flex" : "none",
                boxSizing: "border-box",
                paddingTop: 20,
                flexDirection: "column",
            }}>
                <div>
                    <hr></hr>
                </div>
                <div>
                    <div>{this.getText()["tdlFileName"]}</div>
                    <ElementRectangleButton
                        defaultBackgroundColor={"grey"}
                        handleClick={() => {
                            const tdlFileName = this.getText()["tdlFileName"];
                            const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                            const externalMacros = this.getExternalMacros();
                            // a display without a file, for example a duplicate, opens with the contents shown here
                            const isInFile = tdlFileName !== "";
                            displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
                                tdl: isInFile ? undefined : this.getText()["tdl"],
                                tdlFileNames: [tdlFileName],
                                mode: "operating",
                                editable: true,
                                macros: externalMacros,
                                currentTdlFolder: isInFile ? "" : this.getText()["tdlFolder"],
                                windowId: displayWindowClient.getWindowId(),
                            })
                        }}
                    >
                        Open
                    </ElementRectangleButton>
                </div>
                <div>
                    <hr></hr>
                </div>
                <div>
                    <ElementRectangleButton
                        defaultBackgroundColor={"grey"}
                        handleClick={() => {
                            const tdl = this.getText()["tdl"];
                            if (tdl !== undefined) {
                                void copyText(JSON.stringify(tdl, null, 4));
                            }
                        }}
                    >
                        Copy
                    </ElementRectangleButton>
                </div>

                <code className="language-javascript" style={{
                    whiteSpace: "pre",
                }}>
                    {
                        JSON.stringify(this.getText()["tdl"], null, 4)
                    }
                </code>
            </div>
        )
    }

    _ElementScript = ({ show }: { show: boolean }) => {
        const scriptFullFileName = this.getText()["scriptFullFileName"];
        return <div
            style={{
                display: show === true ? "inline-flex" : "none",
                boxSizing: "border-box",
                paddingTop: 20,
                whiteSpace: "pre-wrap",
                flexDirection: "column",
            }}
        >
            <div
                style={{
                    color: "rgba(100, 100,100, 1)",
                }}
            >
                This file is executed in a separate thread. It could be either a Python or JavaScript code. It is defined in the Canvas.
            </div>
            <div>
                <hr />
            </div>
            <div>
                {scriptFullFileName}
            </div>
            <div>
                <hr />
            </div>
            <div>
                <ElementRectangleButton
                    marginTop={10}
                    marginBottom={10}
                    marginRight={10}
                    defaultBackgroundColor={"grey"}
                    handleClick={() => {
                        const scriptFileContents = this.getText()["scriptFileContents"];
                        if (scriptFileContents !== undefined) {
                            void copyText(scriptFileContents);
                        }
                    }}
                >
                    Copy
                </ElementRectangleButton>
                <ElementRectangleButton
                    marginTop={10}
                    marginBottom={10}
                    defaultBackgroundColor={"grey"}
                    handleClick={() => {
                        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                        g_widgets1.getUtilityWindows().openTextEditorWindow({
                            displayWindowId: displayWindowClient.getWindowId(), // for showing the error message
                            widgetKey: this.getWidgetKey(),
                            fileName: scriptFullFileName, // practically the only info that we need, because we are going to open it in a new window
                            manualOpen: false,  // do not show dialog
                            openNewWindow: true, // open in new TextEditor window
                            fileContent: "",
                        })
                    }}
                >
                    Open in Text Editor
                </ElementRectangleButton>

            </div>

            <code
                className={`${scriptFullFileName}`.endsWith("js") ? "language-javascript" : `${scriptFullFileName}`.endsWith("py") ? "language-python" : ""}
                style={{
                    whiteSpace: "pre",
                }}>
                {this.getText()["scriptFileContents"]}
            </code>
        </div>;
    }

    _ElementMacros = ({ show }: { show: boolean }) => {
        return (
            <div
                style={{
                    display: show === true ? "" : "none",
                    boxSizing: "border-box",
                    paddingTop: 20,

                }}
            >
                <table
                    style={{
                        boxSizing: "border-box",
                        borderCollapse: "collapse",
                        width: "80%",
                    }}
                >
                    <tbody>
                        <tr>
                            <th
                                style={{
                                    border: "1px solid #dddddd",
                                    textAlign: "left",
                                    padding: "8px",
                                }}
                            >
                                Name
                            </th>
                            <th
                                style={{
                                    border: "1px solid #dddddd",
                                    textAlign: "left",
                                    padding: "8px",
                                }}
                            >
                                Value
                            </th>
                        </tr>
                        {this.getExternalMacros().map((nameValue: type_macro_tdl, index: number) => {
                            const name = nameValue[0];
                            const value = nameValue[1];
                            return (
                                <tr
                                    key={`${name}-${index}`}
                                    style={{
                                        backgroundColor: index % 2 === 0 ? "#dddddd" : "white",
                                    }}
                                >
                                    <td
                                        style={{
                                            border: "1px solid #dddddd",
                                            textAlign: "left",
                                            padding: "8px",
                                            boxSizing: "border-box",
                                        }}
                                    >
                                        {name}
                                    </td>
                                    <td
                                        style={{
                                            border: "1px solid #dddddd",
                                            textAlign: "left",
                                            padding: "8px",
                                            boxSizing: "border-box",
                                        }}
                                    >
                                        {value}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    /** They are missing in a viewer that is a part of a display file. */
    private getExternalMacros = (): type_macros_tdl => this.getText()["externalMacros"] ?? [];

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_TdlViewer_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultTdlViewerTdl.type);
        return structuredClone({
            ...defaultTdlViewerTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = TdlViewer.generateDefaultTdl;

    // static method for generating TDL for utility window
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_TdlViewer_tdl => {
        const result = this.generateDefaultTdl();
        result.text["tdl"] = utilityOptions["tdl"] as Record<string, any>;
        result.text["externalMacros"] = utilityOptions["externalMacros"];
        result.text["tdlFileName"] = utilityOptions["tdlFileName"];
        result.text["tdlFolder"] = utilityOptions["tdlFolder"];
        result.text["scriptFileContents"] = utilityOptions["scriptFileContents"];
        result.text["scriptFullFileName"] = utilityOptions["scriptFullFileName"];
        return result;
    };

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
    }
}
