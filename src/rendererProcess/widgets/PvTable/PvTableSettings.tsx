import * as React from "react";
import { splitChannelNames } from "../../channel/splitChannelNames";
import { PvTable } from "./PvTable";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { ElementMacrosTable } from "../../helperWidgets/SharedElements/MacrosTable";

export class PvTableSettings {
    _mainWidget: PvTable;
    constructor(pvTable: PvTable) {
        this._mainWidget = pvTable;
    }

    getMainWidget = () => {
        return this._mainWidget;
    };

    _Element = () => {
        const mainWidget = this.getMainWidget();
        const oldChannelNames = mainWidget.getChannelNamesLevel5();
        const [channelNamesText, setChannelNamesText] = React.useState(oldChannelNames.join("\n"));
        const [fieldNamesText, setFieldNamesText] = React.useState(mainWidget.getFieldlNames().join("\n"));

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    backgroundColor: "rgba(255,255,255,1)",
                    position: "absolute",
                    top: 0,
                    left: 0,
                }}
            >
                <div
                    style={{
                        width: "90%",
                        left: "5%",
                        display: "inline-flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        alignItems: "center",
                        position: "relative",
                    }}
                >
                    <div
                        style={{
                            position: "relative",
                            width: "80%",
                            display: "inline-flex",
                            flexDirection: "column",
                            justifyContent: "flex-start",
                            alignItems: "center",
                        }}
                    >
                        <div style={{ width: "100%" }}>
                            <h2>Macros</h2>
                        </div>
                        {/* the table changes the macros of the widget directly */}
                        <ElementMacrosTable
                            headlineName1={"Name"}
                            headlineName2={"Value"}
                            macrosData={mainWidget.getMacros().getArr()} // [string, string][]
                        ></ElementMacrosTable>
                    </div>
                    <this._ElementNames
                        title="Fields"
                        description="Put one or more fields in box below. They can be separated by comma, space, or new line."
                        text={fieldNamesText}
                        setText={setFieldNamesText}
                    ></this._ElementNames>
                    <this._ElementNames
                        title="Channels"
                        description="Put one or more channel names in box below. Channel names can be separated by comma, space, or new line."
                        text={channelNamesText}
                        setText={setChannelNamesText}
                    ></this._ElementNames>
                    <ElementRectangleButton
                        handleClick={() => {
                            mainWidget.setFieldNames(fieldNamesText.split(/[,|\s]+/).filter(fieldName => fieldName !== ""));
                            // Also connects the channels for the new fields and macros. A list that was not edited keeps its
                            // empty lines, too.
                            mainWidget.setChannelNames(channelNamesText === oldChannelNames.join("\n") ? oldChannelNames : splitChannelNames(channelNamesText));
                            mainWidget.setShowSettings(false);
                        }}
                    >
                        OK
                    </ElementRectangleButton>
                    <div>
                        &nbsp;
                    </div>
                </div>
            </div>
        );
    };

    getElement = () => {
        return <this._Element></this._Element>;
    };

    _ElementNames = ({ title, description, text, setText }: {
        title: string,
        description: string,
        text: string,
        setText: (newText: string) => void,
    }) => {
        return (
            <div
                style={{
                    width: "80%",
                    marginTop: "20px",
                }}
            >
                <div style={{ width: "100%" }}>
                    <h2>{title}</h2>
                    <p> {description}</p>
                </div>

                <form
                    spellCheck={false}
                    style={{
                        width: "100%",
                    }}
                >
                    <textarea
                        style={{
                            width: "95%",
                            height: 200,
                            padding: "5px",
                            margin: "0px",
                            resize: "none",
                            fontSize: this.getMainWidget().getStyle()["fontSize"],
                        }}
                        onChange={(event) => {
                            setText(event.target.value);
                        }}
                        value={text}
                    ></textarea>
                </form>
            </div>
        );
    };
}
