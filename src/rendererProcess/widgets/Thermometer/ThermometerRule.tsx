import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class ThermometerRule extends BaseWidgetRule {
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
			"Use Channel Limit": "RuleUsePvLimits",
			"Min Channel Value": "RuleMinPvValue",
			"Max Channel Value": "RuleMaxPvValue",
			"Use Log Scale": "RuleUseLogScale",
			"Show Channel Value": "RuleShowPvValue",
			"Mercury Color": "RuleFillColor",
			"Tube Color": "RuleContainerColor",
			ShowLabels: "RuleTankShowLabels",
            "Bulb Diameter":"RuleThermometerBulbDiameter",
            "Tube Width": "RuleThermometerTubeWidth",
			"Alarm Border": "RuleAlarmBorder",
			"Invisible in Operation": "RuleInvisibleInOperation",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		this.removeRuleComponentTypes(["Wrap Word", "Show Unit", "Show Channel Value"]);

		this.renewRuleComponent(false);
	}
}
