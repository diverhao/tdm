import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { BaseWidgetRule } from "../BaseWidget/BaseWidgetRule";

export class SlideButtonRule extends BaseWidgetRule {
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
			"Label": "RuleText",
            "Use Channel Items": "RuleChoiceButtonUseChannelItems",
            "Selected BG Color": "RuleChoiceButtonSelectedBackgroundColor",
            "Unselected BG Color": "RuleChoiceButtonUnselectedBackgroundColor",
            "Box Width": "RuleSlideButtonBoxWidth",
            "Box Ratio": "RuleSlideButtonBoxRatio",
			"Bit": "RuleLEDBit",
			"Alarm Border": "RuleAlarmBorder",
            "Fallback Color": "RuleLEDFallbackColor",
            "Item 0 Color": "RuleItem0Color",
            "Item 1 Color": "RuleItem1Color",
			"Invisible in Operation": "RuleInvisibleInOperation",
			Disabled: "RuleDisabled",
		};

		this.addRuleComponentTypes(Object.keys(this.getRuleComponentTypesMap()));
		this.removeRuleComponentTypes(["Show Unit", "Selected BG Color", "Unselected BG Color", "Box Ratio"]);
		this.renewRuleComponent(false);
	}
}
