import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class LEDRule extends BaseWidgetRule {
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
			"Use Channel Items": "RuleChoiceButtonUseChannelItems",
            "Line Width": "RuleLineWidth",
            "Line Color": "RuleLineColor",
            "Bit": "RuleLEDBit",
            "Shape": "RuleLEDShape",
			"Alarm Border": "RuleAlarmBorder",
			"Fallback Color": "RuleLEDFallbackColor",
			"Invisible in Operation": "RuleInvisibleInOperation",
            "Text": "RuleLEDText",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		this.removeRuleComponentTypes(["Show Unit"]);

		this.renewRuleComponent(false);
	}
}
