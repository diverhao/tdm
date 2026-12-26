import * as React from "react";
import { RuleComponent } from "./RuleComponent";
import * as GlobalMethods from "../../../common/GlobalMethods";

export class RuleAngle extends RuleComponent {
	getWidgetValue = () => {
		const style = this.getRule().getRules().getMainWidget().getStyle();
		return style["transform"];
	};

	/**
	 * The angle in the rule tdl, 0 if there is none
	 */
	private getAngle = (): number => {
		return GlobalMethods.parseCSSAngle(`${this.getRule().getPropertyValue()}`);
	};

	ElementPropertyValue = () => {
		// the text as it is typed, it does not need to be a valid angle until the enter key is pressed
		const [angleText, setAngleText] = React.useState(`${this.getAngle()}`);

		return (
			<form
				onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
					this.updatePropertyValue(event, angleText);
					setAngleText(`${this.getAngle()}`);
				}}
				style={this.getRule().getFormStyle()}
			>
				<div>value is</div>
				<input
					style={this.getRule().getInputStyle()}
					type="text"
					name="left"
					value={angleText}
					onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
						setAngleText(event.target.value);
					}}
					// must use enter to change the value
					onBlur={() => {
						setAngleText(`${this.getAngle()}`);
					}}
				/>
			</form>
		);
	};

	updatePropertyValue = (event: React.SyntheticEvent | null | undefined, angleText: string) => {
		event?.preventDefault();

		const angle = Math.min(Math.max(parseInt(angleText), 0), 360);
		if (isNaN(angle) || angle === this.getAngle()) {
			return;
		}
		// it also stores the undo step, no need to flush widget
		this.getRule().setPropertyValue(GlobalMethods.replaceCSSAngle(angle, `${this.getRule().getPropertyValue()}`));
	};

	evaluatePropertyValue = (input: string): { style: { transform: string } } => {
		return { style: { transform: input } };
	};
}
