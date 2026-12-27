import * as React from "react";
import { RuleComponent } from "./RuleComponent";
import type { EmbeddedDisplay } from "../../widgets/EmbeddedDisplay/EmbeddedDisplay";
import { isNumericText } from "../../../common/Epics";

export class RuleEmbeddedDisplaySelectTabIndex extends RuleComponent {
	getWidgetValue = () => {
		return 0;
	};

	ElementPropertyValue = () => {
		const [tab, setTab] = React.useState(`${this.getRule().getPropertyValue()}`);

		return (
			<form
				onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
					this.updatePropertyValue(event, tab);
				}}
				style={this.getRule().getFormStyle()}
			>
				<div>value is</div>
				<input
					style={this.getRule().getInputStyle()}
					type="text"
					name="val"
					value={tab}
					onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
						setTab(event.target.value);
					}}
					// must use enter to change the value
					onBlur={() => {
						setTab(`${this.getRuleTdl()["propertyValue"]}`);
					}}
				/>
			</form>
		);
	};

	updatePropertyValue = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
		if (event) {
			event.preventDefault();
		}

		if (`${propertyValue}` !== `${this.getRule().getPropertyValue()}`) {
			// it also stores the undo step, no need to flush widget
			this.getRule().setPropertyValue(`${propertyValue}`);
		}
	};

	/** The tab is only opened after all rules were evaluated and the widget is drawn, see EmbeddedDisplay.selectTabOfRules() */
	evaluatePropertyValue = (_input: string, calculate: () => unknown): { text?: { selectedTab: number } } => {
		const mainWidget = this.getRule().getRules().getMainWidget() as EmbeddedDisplay;
		let result: unknown = undefined;
		try {
			result = calculate();
		} catch (e) {
			// the comparison of two PVs fails if one has no value. Phoebus shows the file of the display then, on the first tab
			result = mainWidget.getAllMacros().isFromPhoebus() ? 0 : undefined;
		}
		// a quoted "1" is a text
		const tabIndex = typeof result === "string" && isNumericText(result) ? Number(result) : result;
		// a rule for a tab that does not exist does nothing
		return typeof tabIndex === "number" && mainWidget.getDisplay(tabIndex) !== undefined ? { text: { selectedTab: tabIndex } } : {};
	};
}
