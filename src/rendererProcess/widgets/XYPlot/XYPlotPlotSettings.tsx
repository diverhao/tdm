import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { XYPlotPlot } from "./XYPlotPlot";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";

export class XYPlotPlotSettings {
    private _plot: XYPlotPlot;
    private _xAxisComponents: (SidebarNumberInput | SidebarCheckBox)[] = [];
    private _yAxesComponents: (SidebarNumberInput | SidebarCheckBox)[][] = [];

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
        this._xAxisComponents = [
            new SidebarNumberInput(sidebar, xAxis, "valMin", "Min", false, extraStyle),
            new SidebarNumberInput(sidebar, xAxis, "valMax", "Max", false, extraStyle),
            new SidebarCheckBox(sidebar, xAxis, "showGrid", "Show grid"),
            new SidebarNumberInput(sidebar, xAxis, "numGrids", "# of grids", false, extraStyle),
        ];

        this._yAxesComponents = [];
        for (const yAxis of yAxes) {
            const yAxisComponents = [
                new SidebarNumberInput(sidebar, yAxis, "valMin", "Min", false, extraStyle),
                new SidebarNumberInput(sidebar, yAxis, "valMax", "Max", false, extraStyle),
                new SidebarCheckBox(sidebar, yAxis, "showGrid", "Show grid"),
                new SidebarNumberInput(sidebar, yAxis, "numGrids", "# of grids", false, extraStyle),
                new SidebarCheckBox(sidebar, yAxis, "autoScale", "Auto scale"),
            ];
            this._yAxesComponents.push(yAxisComponents);
        }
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
                        {this.getXAxisComponents().map((component: SidebarNumberInput | SidebarCheckBox, index: number) => {
                            return (
                                <component._Element key={index}></component._Element>
                            )
                        })}
                    </div>
                </div>

                {this.getYAxesComponents().map((yAxisComponents: (SidebarNumberInput | SidebarCheckBox)[], index: number) => {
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
                                {yAxisComponents.map((component: SidebarNumberInput | SidebarCheckBox, index: number) => {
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
                    for (let ii = 0; ii < plot.yAxes.length; ii++) {
                        plot.updateTicksInfo(ii);
                    }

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
