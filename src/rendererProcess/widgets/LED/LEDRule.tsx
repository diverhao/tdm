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
			"Item 0 Color": "RuleItem0Color",
			"Item 1 Color": "RuleItem1Color",
			"Invisible in Operation": "RuleInvisibleInOperation",
            "Text": "RuleLEDText",
            "Off Text": "RuleLEDOffText",
            "On Text": "RuleLEDOnText",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		// the rules for one state come from the converter of .bob files
		this.removeRuleComponentTypes(["Show Unit", "Off Text", "On Text"]);

		this.renewRuleComponent(false);
	}
}
