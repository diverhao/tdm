import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class ScaledSliderRule extends BaseWidgetRule {
	constructor(index: number, rules: BaseWidgetRules) {
		super(index, rules);

        // widget-specific rule type name vs global rule type name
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
			"Show Unit": "RuleShowUnit",
            "Min Channel Value": "RuleMinPvValue",
            "Max Channel Value": "RuleMaxPvValue",
            "Use Channel Limits": "RuleUsePvLimits",
            "Show Channel Value": "RuleShowPvValue",
            "Step Size": "RuleStepSize",
            "Outline Color": "RuleOutlineColor",
            "Outline Width": "RuleOutlineWidth",
            "Outline Style": "RuleOutlineStyle",
			"Alarm Border": "RuleAlarmBorder",
			"Invisible in Operation": "RuleInvisibleInOperation",
			Disabled: "RuleDisabled",
		};
		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));

		this.renewRuleComponent(false);
	}
}
