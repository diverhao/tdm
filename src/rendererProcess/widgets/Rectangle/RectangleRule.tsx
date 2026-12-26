import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class RectangleRule extends BaseWidgetRule {

	constructor(index: number, rules: BaseWidgetRules) {
		super(index, rules);

		this._ruleComponentTypesMap = {
			X: "RuleX",
			Y: "RuleY",
			Width: "RuleWidth",
			Height: "RuleHeight",
			Angle: "RuleAngle",
			"Background Color": "RuleBackgroundColor",
            "Line Width": "RuleLineWidth",
            "Line Color": "RuleLineColor",
            "Line Style": "RuleLineStyle",
            "Fill": "RulePolylineFill",
            "Fill Color": "RuleFillColor",
            "Corner Width": "RuleRectangleCornerWidth",
            "Corner Height": "RuleRectangleCornerHeight",
            "Alarm Border": "RuleAlarmBorder",
			"Invisible in Operation": "RuleInvisibleInOperation",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));

        this.renewRuleComponent(false);
	}
}
