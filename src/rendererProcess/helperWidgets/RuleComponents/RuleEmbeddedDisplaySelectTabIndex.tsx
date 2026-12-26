import * as React from "react";
import { RuleComponent } from "./RuleComponent";
import { lazyMathjs } from "../../lazy/lazyLibraries";
import { EmbeddedDisplay } from "../../widgets/EmbeddedDisplay/EmbeddedDisplay";
import { Log } from "../../../common/Log";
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

	evaluatePropertyValue = (_input: string, expression: string): { style?: undefined } => {
		const mainWidget = this.getRule().getRules().getMainWidget();
		const result = lazyMathjs().evaluate(expression);
		// a quoted "1" is a text and never equal to the index of the present tab, so the file would load with every redraw
		const tabIndex = typeof result === "string" && isNumericText(result) ? Number(result) : result;
		try {
			(mainWidget as EmbeddedDisplay).selectTab(tabIndex);
		} catch (e) {
			Log.error(e);
		}

		return {};
	};
}
