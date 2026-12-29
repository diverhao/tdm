import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarCheckBox } from "./SidebarCheckBox";
import { SidebarComponent } from "./SidebarComponent";
import { SidebarStringChoices } from "./SidebarStringChoices";
import { XYPlot } from "../../widgets/XYPlot/XYPlot";
import { XYPlotSidebar } from "../../widgets/XYPlot/XYPlotSidebar";
import { sidebarFormStyle } from "../SharedElements/SidebarBlocks";
import { SidebarXYPlotIconButton } from "./SidebarXYPlotIconButton";
import { SidebarXYPlotNumberInput } from "./SidebarXYPlotNumberInput";
import { SidebarXYPlotYAxis } from "./SidebarXYPlotYAxis";
import type { type_XYPlot_xAxis } from "../../../common/types/type_widget_tdl";

/** A line with a title on the left and an input on the right. */
const formStyle: React.CSSProperties = { ...sidebarFormStyle, width: "100%" };
const inputStyle: React.CSSProperties = { width: "55%" };

/**
 * The x axis in the sidebar of the XY Plot, and above it the title of all traces with the button that adds a trace.
 */
export class SidebarXYPlotXAxis extends SidebarComponent {
    hideContents: boolean = false;

    private readonly autoScale: SidebarCheckBox;
    private readonly displayScale: SidebarStringChoices;
    private readonly showGrid: SidebarCheckBox;

    constructor(sidebar: XYPlotSidebar) {
        super(sidebar);
        const xAxis = this.getPlotXAxis();
        this.autoScale = new SidebarCheckBox(sidebar, xAxis, "autoScale", "Auto scale:");
        this.displayScale = new SidebarStringChoices(
            sidebar, xAxis, "displayScale", "Scale:", { Linear: "Linear", Log10: "Log10" }, {}, () => this.getPlot().updateAllTicksInfo()
        );
        this.showGrid = new SidebarCheckBox(sidebar, xAxis, "showGrid", "Show grid:");
    }

    // required by SidebarComponent, updateXAxis() is used instead
    updateWidget = () => { };

    // ------------------------ update widget ------------------------

    /** Store a new setting of the x axis and draw the plot again. */
    updateXAxis = <K extends keyof type_XYPlot_xAxis>(propertyName: K, newValue: type_XYPlot_xAxis[K]) => {
        const xAxis = this.getPlotXAxis();
        if (xAxis[propertyName] === newValue) {
            return;
        }
        xAxis[propertyName] = newValue;
        commitSidebarEdit(this.getWidgetKey());
    };

    /** Add a trace without channels to the plot and to the sidebar. */
    addTrace = () => {
        const sidebar = this.getSidebar() as XYPlotSidebar;
        const yIndex = sidebar.getYAxes().length;
        // the x and the y channel, a file that was written by hand may have less or more than two for each trace
        const channelNames = this.getMainWidget().getChannelNamesLevel0();
        while (channelNames.length < 2 * yIndex) {
            channelNames.push("");
        }
        channelNames.splice(2 * yIndex, 0, "", "");
        this.getPlot().yAxes.push(this.getPlot().generateDefaultYAxis());
        this.getPlot().initRuntimeData();
        sidebar.getYAxes().push(new SidebarXYPlotYAxis(sidebar.getSidebarXYPlotYAxes(), yIndex));
        commitSidebarEdit(this.getWidgetKey());
    };

    // --------------------------- elements ---------------------------

    _Element = () => {
        return (
            <>
                <this._BlockTitle>
                    <b>Traces</b>
                    <SidebarXYPlotIconButton picture="add-symbol.svg" onClick={this.addTrace} />
                </this._BlockTitle>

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
                        <this._ElementNumber name="valMin">X Val Min:</this._ElementNumber>
                        <this._ElementNumber name="valMax">X Val Max:</this._ElementNumber>
                        {this.autoScale.getElement()}
                        {this.displayScale.getElement()}
                        {this.showGrid.getElement()}
                        <this._ElementNumber name="numGrids">Grid #:</this._ElementNumber>
                    </>
                    }
                </div>
            </>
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
                <b>{`x Axis`}</b>
                <this._ElementHideContents></this._ElementHideContents>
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

    _ElementLabel = () => {
        const [label, setLabel] = React.useState(this.getPlotXAxis()["label"]);
        return (
            <form
                spellCheck={false}
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    this.updateXAxis("label", label);
                }}
                style={formStyle}
            >
                <this._ElementInputLabel
                    value={label}
                    setValue={setLabel}
                    readableText={"X Axis label"}
                    updater={(newValue: string) => this.updateXAxis("label", newValue)}
                >
                    Label:
                </this._ElementInputLabel>
                <input
                    style={inputStyle}
                    type="text"
                    name="label"
                    value={label}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setLabel(event.target.value)}
                    // must use enter to change the value
                    onBlur={() => setLabel(this.getPlotXAxis()["label"])}
                />
            </form>
        );
    };

    _ElementNumber = ({ name, children }: { name: "valMin" | "valMax" | "numGrids", children: React.ReactNode }) => {
        return (
            <SidebarXYPlotNumberInput
                name={name}
                getValue={() => this.getPlotXAxis()[name]}
                updateValue={(newValue: number) => this.updateXAxis(name, newValue)}
            >
                {children}
            </SidebarXYPlotNumberInput>
        );
    };

    // --------------------------- getters ---------------------------

    getPlot = () => {
        return (this.getMainWidget() as XYPlot).getPlot();
    };

    getPlotXAxis = () => {
        return this.getPlot().xAxis;
    };
}
