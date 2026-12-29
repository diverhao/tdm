import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { XYPlotPlot } from "./XYPlotPlot";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";
import type { type_XYPlot_xAxis, type_XYPlot_yAxis } from "../../../common/types/type_widget_tdl";

type AxisComponent = SidebarNumberInput | SidebarCheckBox | SidebarStringChoices;

export class XYPlotPlotSettings {
    private _plot: XYPlotPlot;
    private _xAxisComponents: AxisComponent[] = [];
    private _yAxesComponents: AxisComponent[][] = [];

    constructor(plot: XYPlotPlot) {
        this._plot = plot;
    }

    /** Prepare the inputs of the page for the present traces. Call it when the page opens. */
    createComponents = () => {
        const yAxes = this.getPlot().yAxes;
        const xAxis = this.getPlot().xAxis;
        const mainWidget = this.getPlot().getMainWidget();
        // the inputs are sidebar components, but a widget has no sidebar until it is edited
        mainWidget.createSidebar();
        const sidebar = mainWidget.getSidebar();
        if (sidebar === undefined) {
            return;
        }
        const extraStyle = {
            backgroundColor: "rgba(255,255,255,1)",
            marginTop: 5,
            marginBottom: 5,
            width: "40%",
        }
        const axisComponents = (axis: type_XYPlot_xAxis | type_XYPlot_yAxis): AxisComponent[] => [
            new SidebarNumberInput(sidebar, axis, "valMin", "Min", false, extraStyle),
            new SidebarNumberInput(sidebar, axis, "valMax", "Max", false, extraStyle),
            new SidebarCheckBox(sidebar, axis, "showGrid", "Show grid"),
            new SidebarNumberInput(sidebar, axis, "numGrids", "# of grids", false, extraStyle),
            new SidebarCheckBox(sidebar, axis, "autoScale", "Auto scale"),
            // Switching scales can exclude samples from both axes, including the shared X range.
            new SidebarStringChoices(
                sidebar, axis, "displayScale", "Scale", { Linear: "Linear", Log10: "Log10" }, extraStyle, () => this.getPlot().updateAllTicksInfo()
            ),
        ];
        this._xAxisComponents = axisComponents(xAxis);
        this._yAxesComponents = yAxes.map(axisComponents);
    }

    _Element = () => {
        if (g_widgets1.isEditing()) {
            return null;
        }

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
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        width: "90%",
                        backgroundColor: "rgba(230,230,230,1)",
                        borderRadius: 10,
                        boxSizing: "border-box",
                        flexDirection: "column",
                        alignItems: "center",
                        padding: 10,
                        marginBottom: 10,
                    }}
                >
                    <div
                        style={{
                            display: "inline-flex",
                            width: "40%",
                            boxSizing: "border-box",
                            flexDirection: "column",
                        }}
                    >
                        <b>{"X axis"}</b>
                        {this.getXAxisComponents().map((component, index) => {
                            return (
                                <component._Element key={index}></component._Element>
                            )
                        })}
                    </div>
                </div>

                {this.getYAxesComponents().map((yAxisComponents, index) => {
                    const yAxis = this.getPlot().yAxes[index];
                    return (
                        <div
                            key={index}
                            style={{
                                display: "inline-flex",
                                width: "90%",
                                backgroundColor: "rgba(230,230,230,1)",
                                borderRadius: 10,
                                boxSizing: "border-box",
                                flexDirection: "column",
                                alignItems: "center",
                                padding: 10,
                            }}
                        >
                            <div
                                style={{
                                    display: "inline-flex",
                                    width: "40%",
                                    boxSizing: "border-box",
                                    flexDirection: "column",
                                }}
                            >

                                <div>
                                    Trace {this.getPlot().getMainWidget().expandText(yAxis.label)}
                                </div>
                                {yAxisComponents.map((component, index) => {
                                    return (
                                        <component._Element key={index}></component._Element>
                                    )
                                })}
                            </div>
                        </div>
                    )
                })}

                <this._ElementOKButton></this._ElementOKButton>
            </div>
        );
    };

    _ElementOKButton = () => {
        return (
            <ElementRectangleButton
                marginTop={10}
                marginBottom={10}
                handleClick={() => {
                    const plot = this.getPlot();
                    plot.getMainWidget().showSettings = false;
                    plot.updateAllTicksInfo();

                    g_widgets1.addToForceUpdateWidgets(plot.getMainWidget().getWidgetKey());
                    g_widgets1.addToForceUpdateWidgets("GroupSelection2");
                    g_flushWidgets();
                }}
            >
                OK
            </ElementRectangleButton>
        )
    }

    // -------------------- getters -----------------------

    getPlot = () => {
        return this._plot;
    }

    getElementSettings = () => {
        return <this._Element></this._Element>;
    };

    getXAxisComponents = () => {
        return this._xAxisComponents;
    }

    getYAxesComponents = () => {
        return this._yAxesComponents;
    }
}
