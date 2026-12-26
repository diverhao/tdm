import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class BinaryImageRule extends BaseWidgetRule {
	constructor(index: number, rules: BaseWidgetRules) {
		super(index, rules);

        this._ruleComponentTypesMap = {
			X: "RuleX",
			Y: "RuleY",
			Width: "RuleWidth",
			Height: "RuleHeight",
			Angle: "RuleAngle",
			"Background Color": "RuleBackgroundColor",
			"Border Width": "RuleBorderWidth",
			"Border Color": "RuleBorderColor",
			"Horizontal Align": "RuleXAlign",
			"Vertical Align": "RuleYAlign",
			"Alarm Border": "RuleAlarmBorder",
			"Invisible in Operation": "RuleInvisibleInOperation",
		};

        this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));

		this.renewRuleComponent(false);
	}
}
