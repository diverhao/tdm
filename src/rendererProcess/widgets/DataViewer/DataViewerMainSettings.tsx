import { DataViewer } from "./DataViewer";
import { settingsIndexChoices } from "./DataViewerPlot"
import * as React from "react";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { DataViewerSidebar } from "./DataViewerSidebar";

export class DataViewerMainSettings {
    _mainWidget: DataViewer;

    constructor(mainWidget: DataViewer) {
        this._mainWidget = mainWidget;
    }

    _Element = () => {
        if (this.getMainWidget().getSettingsIndex() !== settingsIndexChoices.MAIN) {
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
                    paddingTop: 30,
                    display: "inline-flex",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    boxSizing: "border-box",
                    flexDirection: "column",
                    border: "none",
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
                        alignItems: "flex-start",
                        width: "90%",
                        boxSizing: "border-box",
                        borderRadius: 10,
                        backgroundColor: "rgba(230, 230, 230, 1)",
                        padding: 10,
                        marginBottom: 10,
                    }}
                >
                    <div style={{
                        width: "45%",
                    }}>
                        <div
                            style={{
                                width: "50%",
                                display: "inline-flex",
                                flexDirection: "row",
                            }}
                        >
                            {this.getSidebar()?.getSidebarBackgroundColor_setting_page().getElement()}
                        </div>
                        {this.getSidebar()?.getSidebarPeriod_setting_page().getElement()}
                        {this.getSidebar()?.getSidebarMouseWheelZoomFactor_setting_page().getElement()}
                        {this.getSidebar()?.getSidebarFontFamily_setting_page().getElement()}
                        {this.getSidebar()?.getSidebarFontSize_setting_page().getElement()}
                        {this.getSidebar()?.getSidebarFontWeight_setting_page().getElement()}
                        {this.getSidebar()?.getSidebarFontStyle_setting_page().getElement()}
                    </div>
                </div>
                <this._ElementSettingsOKButton></this._ElementSettingsOKButton>
            </div>
        )
    }

    _ElementSettingsOKButton = () => {
        return (
            <ElementRectangleButton
                marginTop={10}
                marginBottom={10}
                handleClick={() => {
                    this.getMainWidget().setSettingsIndex(settingsIndexChoices.NONE);
                    this.getMainWidget().updatePlot();
                }}
            >
                OK
            </ElementRectangleButton>
        )
    }

    // ----------------- getters ----------------------

    getMainWidget = () => {
        return this._mainWidget;
    };

    getElement = () => {
        return <this._Element></this._Element>;
    };

    getSidebar = () => {
        return this.getMainWidget().getSidebar() as DataViewerSidebar;
    };
}
