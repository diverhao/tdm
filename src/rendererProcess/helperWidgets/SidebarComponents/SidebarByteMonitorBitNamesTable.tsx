import * as React from "react";
import { SidebarComponent } from "./SidebarComponent";
import { ByteMonitor } from "../../widgets/ByteMonitor/ByteMonitor";
import { ElementMacrosTableSingleColumnData } from "../SharedElements/MacrosTable";

/**
 * Represents the table of the bit names of a Byte Monitor in the sidebar.
 */
export class SidebarByteMonitorBitNamesTable extends SidebarComponent {
    _Element = () => {
        const mainWidget = this.getMainWidget() as ByteMonitor;
        return (
            <>
                <this._BlockTitle>
                    <div style={{ display: "inline-flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
                        <div>
                            <b>Bit names</b>
                        </div>
                    </div>
                </this._BlockTitle>
                <this._BlockBody>
                    <div
                        style={{
                            display: "inline-block",
                        }}
                    >
                        <ElementMacrosTableSingleColumnData
                            headlineName1={"Bit #"}
                            headlineName2={"Bit name"}
                            macrosData={mainWidget.getBitNames()}
                            widgetKey={this.getWidgetKey()}
                            indexOffset={this.getMainWidget().getAllText()["bitStart"]}
                        >
                        </ElementMacrosTableSingleColumnData>
                    </div>
                </this._BlockBody>
            </>
        );
    };

    // no need to update widget from this sidebar component
    updateWidget = () => { };
}
