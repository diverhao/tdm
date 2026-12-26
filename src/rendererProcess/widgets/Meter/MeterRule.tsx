import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class MeterRule extends BaseWidgetRule {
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
			"Horizontal Align": "RuleXAlign",
			"Vertical Align": "RuleYAlign",
			"Wrap Word": "RuleWrapWord",
			"Show Unit": "RuleShowUnit",
            "Use Channel Limit": "RuleUsePvLimits",
            "Min Channel Value": "RuleMinPvValue",
            "Max Channel Value": "RuleMaxPvValue",
            "Use Log Scale": "RuleUseLogScale",
            "Show Channel Value": "RuleShowPvValue",
            "Angle Range": "RuleMeterAngleRange",
            "Pointer Color": "RuleMeterPointerColor",
            "Pointer Length [%]": "RuleMeterPointerLengthPercentage",
            "Pointer Thickness": "RuleMeterPointerThickness",
            "Label Position [%]": "RuleMeterLabelPositionPercentage",
			"Alarm Border": "RuleAlarmBorder",
			"Invisible in Operation": "RuleInvisibleInOperation",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		this.removeRuleComponentTypes(["Use Log Scale"]);

		this.renewRuleComponent(false);
	}
}
