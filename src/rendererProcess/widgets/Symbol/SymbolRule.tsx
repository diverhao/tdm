import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class SymbolRule extends BaseWidgetRule {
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
			"Picture Opacity": "RulePictureOpacity",
			"Pic Stretch to Fit": "RulePictureStretchToFit",
			"Default File Name": "RuleMediaDefaultFileName",
			"Wrap Word": "RuleWrapWord",
			"Show Unit": "RuleShowUnit",
            "Show Channel Value": "RuleShowPvValue",
			"Alarm Border": "RuleAlarmBorder",
			"Invisible in Operation": "RuleInvisibleInOperation",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		this.removeRuleComponentTypes(["Text Color", "Show Unit", "Show Channel Value"]);

		this.renewRuleComponent(false);
	}
}
