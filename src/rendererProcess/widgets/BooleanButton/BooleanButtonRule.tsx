import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class BooleanButtonRule extends BaseWidgetRule {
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
            "Horizontal Align": "RuleXAlign",
            "Vertical Align": "RuleYAlign",
            "Wrap Word": "RuleWrapWord",
            "Show Unit": "RuleShowUnit",
            "Use Channel Items": "RuleChoiceButtonUseChannelItems",
            "Use Pictures": "RuleBooleanButtonUsePictures",
            "Show LED": "RuleBooleanButtonShowLED",
            "Bit": "RuleLEDBit",
            "Alarm Border": "RuleAlarmBorder",
            "Fallback Color": "RuleLEDFallbackColor",
            "On Color": "RuleBooleanButtonOnColor",
            "Off Color": "RuleBooleanButtonOffColor",
            "Text": "RuleLEDText",
            "Off Text": "RuleLEDOffText",
            "On Text": "RuleLEDOnText",
            "Outline Color": "RuleOutlineColor",
            "Outline Width": "RuleOutlineWidth",
            "Outline Style": "RuleOutlineStyle",
			"Invisible in Operation": "RuleInvisibleInOperation",
			Disabled: "RuleDisabled",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		// the rules for one state come from the converter of .bob files
		this.removeRuleComponentTypes(["Show Unit", "Off Text", "On Text"]);
		this.renewRuleComponent(false);
	}
}
