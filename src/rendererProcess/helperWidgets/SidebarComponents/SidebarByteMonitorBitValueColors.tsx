import { SidebarComponent } from "./SidebarComponent";
import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { ByteMonitor } from "../../widgets/ByteMonitor/ByteMonitor";
import { Collapsible } from "../ColorPicker/Collapsible";
import * as GlobalMethods from "../../../common/GlobalMethods";

export class SidebarByteMonitorBitValueColors extends SidebarComponent {
	_Element = () => {
		const mainWidget = this.getMainWidget() as ByteMonitor;

		return (
			<>
				<this._BlockBody>
					<div
						style={{
							display: "inline-flex",
							flexDirection: "row",
							width: "100%",
							justifyContent: "space-between",
							alignItems: "center",
						}}
					>
						<Collapsible
							rgbColorStr={`${mainWidget.getItemColors()[0]}`}
							updateFromSidebar={(
								event: React.SyntheticEvent | null | undefined,
								_propertyName: string,
								propertyValue: number | string | number[] | string[] | boolean | undefined
							) => {
								this.updateWidgetColor(event, propertyValue, 0);
							}}
							title={`Value 0 Color`}
							eventName={"value-0-color"}
						/>
					</div>
					<div
						style={{
							display: "inline-flex",
							flexDirection: "row",
							width: "100%",
							justifyContent: "space-between",
							alignItems: "center",
						}}
					>
						<Collapsible
							rgbColorStr={`${mainWidget.getItemColors()[1]}`}
							updateFromSidebar={(
								event: React.SyntheticEvent | null | undefined,
								_propertyName: string,
								propertyValue: number | string | number[] | string[] | boolean | undefined
							) => {
								this.updateWidgetColor(event, propertyValue, 1);
							}}
							title={`Value 1 Color`}
							eventName={"value-1-color"}
						/>
					</div>
				</this._BlockBody>
			</>
		);
	};

	updateWidgetColor = (event: React.SyntheticEvent | null | undefined, propertyValue: string | number | boolean | number[] | string[] | undefined, index: number) => {
		if (event) {
			event.preventDefault();
		}

		const mainWidget = this.getMainWidget() as ByteMonitor;
		const newVal = GlobalMethods.rgbaArrayToRgbaStr(propertyValue as number[]);
		const oldVal = `${mainWidget.getItemColors()[index]}`;
		if (newVal === oldVal) {
			return;
		} else {
			mainWidget.getItemColors()[index] = newVal;
		}

		commitSidebarEdit(mainWidget.getWidgetKey(), false);
	};

	// no need to update widget from this sidebar component
	updateWidget = () => { };
}
