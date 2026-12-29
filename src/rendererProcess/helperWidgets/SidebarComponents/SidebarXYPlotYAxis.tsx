import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { sidebarFormStyle } from "../SharedElements/SidebarBlocks";
import { SidebarXYPlotIconButton } from "./SidebarXYPlotIconButton";
import { SidebarXYPlotNumberInput } from "./SidebarXYPlotNumberInput";
import { SidebarXYPlotYAxes } from "./SidebarXYPlotYAxes";
import { XYPlot } from "../../widgets/XYPlot/XYPlot";
import { Collapsible } from "../ColorPicker/Collapsible";
import { rgbaArrayToRgbaStr } from "../../../common/GlobalMethods";
import type { type_XYPlot_yAxis } from "../../../common/types/type_widget_tdl";

/** A line with a title on the left and an input on the right. */
const formStyle: React.CSSProperties = { ...sidebarFormStyle, width: "100%" };
const inputStyle: React.CSSProperties = { width: "55%" };

/**
 * The settings of one trace in the sidebar of the XY Plot: its two channels, its y axis and the look of its curve.
 */
export class SidebarXYPlotYAxis {
    yIndex: number;
    yAxes: SidebarXYPlotYAxes;
    hideContents: boolean = false;
    ElementInputLabel: SidebarXYPlotYAxes["_ElementInputLabel"];

    constructor(sidebarXYPlotYAxes: SidebarXYPlotYAxes, yIndex: number) {
        this.yAxes = sidebarXYPlotYAxes;
        this.yIndex = yIndex;
        this.ElementInputLabel = this.yAxes._ElementInputLabel;
    }

    // ------------------------ update widget ------------------------

    /** Store a new setting of this trace and draw the plot again. The color picker records the history itself. */
    updateYAxis = <K extends keyof type_XYPlot_yAxis>(propertyName: K, newValue: type_XYPlot_yAxis[K], recordHistory: boolean = true) => {
        const yAxis = this.getPlotYAxis();
        if (yAxis[propertyName] === newValue) {
            return;
        }
        yAxis[propertyName] = newValue;
        commitSidebarEdit(this.getMainWidget().getWidgetKey(), recordHistory);
    };

    /** The channel names of all traces are in one list: the x name and then the y name of each trace. */
    private getChannelNameIndex = (axis: "x" | "y") => {
        return this.yIndex * 2 + (axis === "x" ? 0 : 1);
    };

    updateChannelName = (axis: "x" | "y", newName: string) => {
        const channelNames = this.getMainWidget().getChannelNamesLevel0();
        const index = this.getChannelNameIndex(axis);
        if (channelNames[index] === newName) {
            return;
        }
        // a file that was written by hand may have less than two names for each trace
        while (channelNames.length < index) {
            channelNames.push("");
        }
        channelNames[index] = newName;
        commitSidebarEdit(this.getMainWidget().getWidgetKey());
    };

    /** Remove this trace from the plot and from the sidebar. */
    removeTrace = () => {
        this.getMainWidget().getChannelNamesLevel0().splice(this.yIndex * 2, 2);
        this.getPlotYAxes().splice(this.yIndex, 1);
        const plot = this.getPlot();
        if (this.yIndex < plot.selectedTraceIndex) {
            plot.selectedTraceIndex--;
        }
        plot.initRuntimeData();
        this.yAxes.yAxes.splice(this.yIndex, 1);
        this.yAxes.yAxes.forEach((yAxis, index) => yAxis.yIndex = index);
        commitSidebarEdit(this.getMainWidget().getWidgetKey());
    };

    // --------------------------- elements ---------------------------

    _Element = () => {
        return (
            <div
                style={{
                    width: "100%",
                    display: "inline-flex",
                    flexDirection: "column",
                    marginTop: 5,
                }}
            >
                <this._ElementTitle></this._ElementTitle>
                {this.hideContents ? null : <>
                    <this._ElementLabel></this._ElementLabel>
                    <this._ElementChannelName axis="x"></this._ElementChannelName>
                    <this._ElementChannelName axis="y"></this._ElementChannelName>
                    <this._ElementNumber name="valMin">Y min</this._ElementNumber>
                    <this._ElementNumber name="valMax">Y max:</this._ElementNumber>
                    <this._ElementCheckBox name="autoScale">Auto scale:</this._ElementCheckBox>
                    <this._ElementScale></this._ElementScale>
                    <this._ElementCheckBox name="showGrid">Show grid:</this._ElementCheckBox>
                    <this._ElementNumber name="numGrids">Grid #</this._ElementNumber>
                    <this._ElementNumber name="lineWidth">Line width:</this._ElementNumber>
                    <this._ElementLineColor></this._ElementLineColor>
                    <this._ElementLineStyle></this._ElementLineStyle>
                    <this._ElementPointType></this._ElementPointType>
                    <this._ElementNumber name="pointSize">Point size</this._ElementNumber>
                </>
                }
            </div>
        );
    };

    _ElementTitle = () => {
        return (
            <div
                style={{
                    ...formStyle,
                    backgroundColor: "rgba(200, 200, 200, 1)",
                }}
            >
                <div>
                    <b>{`Trace #${this.yIndex}`}</b>
                </div>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                }}>
                    <SidebarXYPlotIconButton picture="delete-symbol.svg" marginRight={8} onClick={this.removeTrace} />
                    <this._ElementHideContents></this._ElementHideContents>
                </div>
            </div>
        );
    };

    _ElementHideContents = () => {
        const [hideContents, setHideContents] = React.useState(this.hideContents);
        return (
            <SidebarXYPlotIconButton
                picture={hideContents ? "arrowDown-thin.svg" : "arrowUp-thin.svg"}
                marginRight={5}
                onClick={() => {
                    this.hideContents = !hideContents;
                    setHideContents(!hideContents);
                    commitSidebarEdit(this.getMainWidget().getWidgetKey(), false);
                }}
            />
        );
    };

    _ElementCheckBox = ({ name, children }: { name: "autoScale" | "showGrid", children: React.ReactNode }) => {
        const [checked, setChecked] = React.useState<boolean>(this.getPlotYAxis()[name]);

        return (
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => event.preventDefault()}
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    width: "100%",
                }}
            >
                <div>{children}</div>
                <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                        this.updateYAxis(name, !checked);
                        setChecked(!checked);
                    }}
                />
            </form>
        );
    };

    _ElementNumber = ({ name, children }: { name: "valMin" | "valMax" | "numGrids" | "lineWidth" | "pointSize", children: React.ReactNode }) => {
        return (
            <SidebarXYPlotNumberInput
                name={name}
                getValue={() => this.getPlotYAxis()[name]}
                updateValue={(newValue: number) => this.updateYAxis(name, newValue)}
            >
                {children}
            </SidebarXYPlotNumberInput>
        );
    };

    _ElementScale = () => {
        return (
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => event.preventDefault()}
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    width: "100%",
                }}
            >
                <div>Scale:</div>
                <select
                    style={{ fontFamily: "inherit", width: "60%" }}
                    onChange={(event) => this.updateYAxis("displayScale", event.target.value as "Linear" | "Log10")}
                    defaultValue={this.getPlotYAxis()["displayScale"]}
                >
                    <option value="Linear">Linear</option>
                    <option value="Log10">Log10</option>
                </select>
            </form>
        );
    };

    _ElementChannelName = ({ axis }: { axis: "x" | "y" }) => {
        const getChannelName = () => this.getMainWidget().getChannelNamesLevel0()[this.getChannelNameIndex(axis)];
        const [channelName, setChannelName] = React.useState(getChannelName());
        const axisName = axis === "x" ? "X" : "Y";
        return (
            <form
                spellCheck={false}
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    this.updateChannelName(axis, channelName);
                }}
                style={formStyle}
            >
                <this.ElementInputLabel
                    value={channelName}
                    setValue={setChannelName}
                    readableText={`${axisName} Axis channel name`}
                    updater={(newValue: string) => this.updateChannelName(axis, newValue)}
                >
                    {`${axisName} Channel`}
                </this.ElementInputLabel>
                <input
                    style={inputStyle}
                    type="text"
                    name="channelName"
                    value={channelName}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setChannelName(event.target.value)}
                    // must use enter to change the value
                    onBlur={() => setChannelName(getChannelName())}
                />
            </form>
        );
    };

    _ElementLabel = () => {
        const [label, setLabel] = React.useState(this.getPlotYAxis()["label"]);
        return (
            <form
                spellCheck={false}
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    this.updateYAxis("label", label);
                }}
                style={formStyle}
            >
                <this.ElementInputLabel
                    value={label}
                    setValue={setLabel}
                    readableText={"Y Axis label"}
                    updater={(newValue: string) => this.updateYAxis("label", newValue)}
                >
                    Label:
                </this.ElementInputLabel>
                <input
                    style={inputStyle}
                    type="text"
                    name="label"
                    value={label}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setLabel(event.target.value)}
                    // must use enter to change the value
                    onBlur={() => setLabel(this.getPlotYAxis()["label"])}
                />
            </form>
        );
    };

    _ElementLineColor = () => {
        return (
            <Collapsible
                rgbColorStr={this.getPlotYAxis()["lineColor"]}
                updateFromSidebar={(_event: unknown, _propertyName: string, newColor: number[]) => {
                    this.updateYAxis("lineColor", rgbaArrayToRgbaStr(newColor), false);
                }}
                title={"Line color"}
                eventName={"text-color"}
            />
        );
    };

    _ElementPointType = () => {
        return (
            <form style={formStyle}>
                <div>Point type</div>
                <select
                    style={{ width: "59%" }}
                    onChange={(event) => this.updateYAxis("pointType", event.target.value)}
                    defaultValue={this.getPlotYAxis()["pointType"]}
                >
                    <option value="none">None</option>
                    <option value="circle">Circle</option>
                    <option value="square">Square</option>
                    <option value="diamond">Diamond</option>
                    <option value="x">X</option>
                    <option value="triangle">Triangle</option>
                    <option value="asterisk">Asterisk</option>
                </select>
            </form>
        );
    };

    _ElementLineStyle = () => {
        const { lineStyle } = this.getPlotYAxis();
        return (
            <form style={formStyle}>
                <div>Line Style</div>
                <select
                    style={{ width: "59%" }}
                    onChange={(event) => this.updateYAxis("lineStyle", event.target.value)}
                    defaultValue={lineStyle}
                >
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="dotted">Dotted</option>
                    {/* a trace from a .bob file can have one of these two */}
                    {lineStyle === "dash-dot" ? <option value="dash-dot">Dash Dot</option> : null}
                    {lineStyle === "dash-dot-dot" ? <option value="dash-dot-dot">Dash Dot Dot</option> : null}
                    <option value="none">None</option>
                </select>
            </form>
        );
    };

    // --------------------------- getters ---------------------------

    getMainWidget = () => {
        return this.yAxes.getMainWidget() as XYPlot;
    };

    getPlot = () => {
        return this.getMainWidget().getPlot();
    };

    getPlotYAxes = () => {
        return this.getPlot().yAxes;
    };

    getPlotYAxis = () => {
        return this.getPlotYAxes()[this.yIndex];
    };
}
