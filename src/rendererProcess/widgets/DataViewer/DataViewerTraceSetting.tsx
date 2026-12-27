import * as React from "react";
import { settingsIndexChoices } from "./DataViewerPlot";
import { type_DataViewer_yAxis } from "../../../common/types/type_widget_tdl";
import { DataViewer } from "./DataViewer";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import { useChannelNameHint } from "../../helperWidgets/ChannelNameHint/useChannelNameHint";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";
import { SidebarColor } from "../../helperWidgets/SidebarComponents/SidebarColor";

export class DataViewerTraceSetting {
    private readonly _mainWidget: DataViewer;

    constructor(mainWidget: DataViewer) {
        this._mainWidget = mainWidget;
    }

    _ElementRaw = ({ yAxis }: { yAxis: type_DataViewer_yAxis }) => {

        const sidebar = this.getMainWidget().getSidebar();
        if (sidebar === undefined) {
            return null;
        }

        const extraStyle = {
            backgroundColor: "rgba(255,255,255,1)",
        }
        const valMinComponent = new SidebarNumberInput(sidebar, yAxis, "valMin", "Min", false, extraStyle);
        const valMaxComponent = new SidebarNumberInput(sidebar, yAxis, "valMax", "Max", false, extraStyle);
        const lineWidthComponent = new SidebarNumberInput(sidebar, yAxis, "lineWidth", "Line width", false, extraStyle);
        const bufferSizeComponent = new SidebarNumberInput(sidebar, yAxis, "bufferSize", "Buffer size", false, extraStyle, 1);
        const showComponent = new SidebarCheckBox(sidebar, yAxis, "show", "Show");
        const yScaleComponent = new SidebarStringChoices(sidebar, yAxis, "displayScale", "Y scale", {
            Linear: "Linear",
            Log10: "Log10",
        }, {...extraStyle, width: "68.5%"});
        const lineColorComponent = new SidebarColor(sidebar, yAxis, "lineColor", "Line color");

        return (
            <div
                style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: "100%",
                    height: "100%",
                    backgroundColor: "white",
                    overflowY: "auto",
                    padding: 15,
                    display: "inline-flex",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    boxSizing: "border-box",
                    flexDirection: "column",
                    border: "solid 1px rgba(0,0,0,1)",
                    fontSize: defaultFontSize,
                    fontFamily: defaultFontFamily,
                    fontStyle: defaultFontStyle,
                    fontWeight: defaultFontWeight,
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        justifyContent: "flex-start",
                        alignItems: "center",
                        width: "90%",
                        boxSizing: "border-box",
                        borderRadius: 10,
                        backgroundColor: "rgba(230, 230, 230, 1)",
                        padding: 10,
                        marginBottom: 10,
                    }}
                >
                    <this._ElementChannelNameInput></this._ElementChannelNameInput>
                    <div style={{
                        width: "45%",
                    }}>

                        {valMinComponent.getElement()}
                        {valMaxComponent.getElement()}
                        {lineWidthComponent.getElement()}
                        {bufferSizeComponent.getElement()}
                        {showComponent.getElement()}
                        {yScaleComponent.getElement()}
                        <div
                            style={{
                                width: "50%",
                                display: "inline-flex",
                                flexDirection: "row",
                            }}
                        >

                            {lineColorComponent.getElement()}
                        </div>
                    </div>
                </div>
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        width: "90%",
                    }}>
                    <this._ElementRemoveTraceButton></this._ElementRemoveTraceButton>
                    <this._ElementOKButton></this._ElementOKButton>
                    <this._ElementFakeButton></this._ElementFakeButton>
                </div>

            </div>
        )
    };

    _ElementRemoveTraceButton = () => {
        const index = this.getMainWidget().getSettingsIndex();
        return (
            <ElementRectangleButton
                defaultBackgroundColor={"rgba(255,0,0,1)"}
                highlightBackgroundColor={"rgba(255,0,0,0.8)"}
                marginTop={10}
                marginBottom={10}
                handleClick={() => {
                    this.getPlot().removeTrace(index);
                }}
            >
                Remove
            </ElementRectangleButton>
        )
    }

    _ElementOKButton = () => {
        return (
            <ElementRectangleButton
                marginTop={10}
                marginBottom={10}
                handleClick={() => {
                    this.getMainWidget().setSettingsIndex(settingsIndexChoices.NONE);
                    this.getPlot().updatePlot();
                }}
            >
                OK
            </ElementRectangleButton>
        )
    }

    /** Keeps the OK button in the middle. */
    _ElementFakeButton = () => {
        return (
            <div>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</div>
        )
    }

    _ElementChannelNameInput = () => {
        const index = this.getMainWidget().getSettingsIndex();
        const elementRefChannelNameInput = React.useRef<HTMLInputElement>(null);
        const channelName = this.getChannelNames()[index];
        const [channelNameInput, setChannelNameInput] = React.useState(channelName);

        // channel name hint
        const formElementRef = React.useRef<HTMLFormElement>(null);
        const channelNameHint = useChannelNameHint(() => {
            const recForm = formElementRef.current?.getBoundingClientRect();
            return recForm && {
                left: recForm.left,
                top: recForm.top + recForm.height + 5,
                width: recForm.width - 5,
                maxHeight: 200,
            };
        }, (channelName: string) => {
            setChannelNameInput(channelName);
            channelNameHint.hide();
            this.getPlot().renameTrace(index, channelName);
            this.updatePlotLater(500);
        });

        return (
            <form
                ref={formElementRef}
                style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "100%",
                    fontSize: 25,
                    marginTop: 20,
                    marginBottom: 15,
                }}
                onSubmit={(event) => {
                    event.preventDefault();
                    channelNameHint.hide();
                    this.getPlot().renameTrace(index, channelNameInput);
                    this.updatePlotLater(5000);
                }}
            >
                <input
                    ref={elementRefChannelNameInput}
                    style={{
                        fontSize: 25,
                        width: "70%",
                        outline: "none",
                        border: "none",
                        borderRadius: 0,
                        padding: 5,
                        boxSizing: "border-box",
                    }}
                    spellCheck={false}
                    value={channelNameInput}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        setChannelNameInput(event.target.value);
                        channelNameHint.search(event.target.value);
                    }}
                    onBlur={() => {
                        channelNameHint.hide();

                        if (elementRefChannelNameInput.current !== null) {
                            elementRefChannelNameInput.current.style["color"] = "rgba(0,0,0,1)";
                        }
                        const orig = this.getChannelNames()[index];
                        if (orig !== channelNameInput) {
                            setChannelNameInput(orig);
                        }
                    }}
                    placeholder="Channel Name"
                    onFocus={() => {
                        if (elementRefChannelNameInput.current !== null) {
                            elementRefChannelNameInput.current.style["color"] = "rgba(255,0,0,1)";
                        }
                    }}
                    onMouseEnter={() => {
                        if (elementRefChannelNameInput.current !== null) {
                            elementRefChannelNameInput.current.style["color"] = "rgba(255,0,0,1)";
                        }
                    }}
                    onMouseLeave={() => {
                        if (document.activeElement !== elementRefChannelNameInput.current &&
                            elementRefChannelNameInput.current !== null) {
                            elementRefChannelNameInput.current.style["color"] = "rgba(0,0,0,1)";
                        }
                    }}
                ></input>

                {channelNameHint.element}

            </form>
        )
    }

    /** Show the first samples of a new PV before the next periodic update. */
    private updatePlotLater = (delay: number) => {
        this.getMainWidget().addSchedule(setTimeout(() => this.getPlot().updatePlot(), delay));
    };

    getElement = () => {
        const yAxis = this.getPlot().yAxes[this.getMainWidget().getSettingsIndex()];
        if (yAxis === undefined) {
            return null;
        } else {
            return <this._Element yAxis={yAxis}></this._Element>
        }
    }

    _Element = React.memo(({ yAxis }: { yAxis: type_DataViewer_yAxis }) => this._ElementRaw({ yAxis }));

    // ------------------- getters ----------------------

    getMainWidget = () => {
        return this._mainWidget;
    }

    getPlot = () => {
        return this.getMainWidget().getPlot();
    }

    getChannelNames = () => {
        return this.getMainWidget().getChannelNames();
    }
}