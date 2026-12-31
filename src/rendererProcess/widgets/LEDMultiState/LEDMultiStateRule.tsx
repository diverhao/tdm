import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class LEDMultiStateRule extends BaseWidgetRule {
	constructor(index: number, rules: BaseWidgetRules) {
		super(index, rules);

		this._ruleComponentTypesMap = {
			X: "RuleX",
			Y: "RuleY",
			Width: "RuleWidth",
			Height: "RuleHeight",
			Angle: "RuleAngle",
			"Background Color": "RuleBackgroundColor",
			"Text Color": "RuleColor",
			"Font Size": "RuleFontSize",
			"Border Width": "RuleBorderWidth",
			"Border Color": "RuleBorderColor",
			"Wrap Word": "RuleWrapWord",
			"Show Unit": "RuleShowUnit",
            "Line Width": "RuleLineWidth",
            "Line Color": "RuleLineColor",
            "Shape": "RuleLEDShape",
			"Alarm Border": "RuleAlarmBorder",
			"Fallback Color": "RuleLEDFallbackColor",
			"Item 0 Color": "RuleItem0Color",
			"Item 1 Color": "RuleItem1Color",
            "Fallback Text": "RuleLEDMultiStateFallbackText",
			"Invisible in Operation": "RuleInvisibleInOperation",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		this.removeRuleComponentTypes(["Show Unit"]);

		this.renewRuleComponent(false);
	}
}
