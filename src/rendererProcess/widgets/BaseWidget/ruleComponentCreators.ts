import { FontsData } from "../../global/FontsData";
import { RuleAngle } from "../../helperWidgets/RuleComponents/RuleAngle";
import { RuleCheckBoxComponent } from "../../helperWidgets/RuleComponents/RuleCheckBoxComponent";
import { RuleChoicesComponent } from "../../helperWidgets/RuleComponents/RuleChoicesComponent";
import { RuleColorComponent } from "../../helperWidgets/RuleComponents/RuleColorComponent";
import type { RuleComponent } from "../../helperWidgets/RuleComponents/RuleComponent";
import { RuleEmbeddedDisplaySelectTabIndex } from "../../helperWidgets/RuleComponents/RuleEmbeddedDisplaySelectTabIndex";
import { RuleInputComponent } from "../../helperWidgets/RuleComponents/RuleInputComponent";
import type { BaseWidgetRule } from "./BaseWidgetRule";

/**
 * Contains all rule types: the functions that create the editor and evaluator of one property.
 *
 * The rule class of a widget maps the human readable names of its properties to these names, see _ruleComponentTypesMap.
 */
export const ruleComponentCreators: Record<string, ((rule: BaseWidgetRule) => RuleComponent) | undefined> = {
    RuleX: (rule) => new RuleInputComponent(rule, "style", "left", "number"),
    RuleY: (rule) => new RuleInputComponent(rule, "style", "top", "number"),
    RuleWidth: (rule) => new RuleInputComponent(rule, "style", "width", "number"),
    RuleHeight: (rule) => new RuleInputComponent(rule, "style", "height", "number"),
    RuleAngle: (rule) => new RuleAngle(rule),
    RuleBackgroundColor: (rule) => new RuleColorComponent(rule, "style", "backgroundColor"),
    RuleColor: (rule) => new RuleColorComponent(rule, "style", "color"),
    RuleBorderColor: (rule) => new RuleColorComponent(rule, "style", "borderColor"),
    RuleBorderWidth: (rule) => new RuleInputComponent(rule, "style", "borderWidth", "number"),
    RuleLineWidth: (rule) => new RuleInputComponent(rule, "text", "lineWidth", "number"),
    RuleLineColor: (rule) => new RuleColorComponent(rule, "text", "lineColor"),
    RuleLineStyle: (rule) => new RuleChoicesComponent(rule, "text", "lineStyle", "string", {
        Solid: "solid",
        Dashed: "dashed",
        Dotted: "dotted",
        "Dash Dot": "dash-dot",
        "Dash Dot Dot": "dash-dot-dot",
    }),
    RuleShowArrowHead: (rule) => new RuleCheckBoxComponent(rule, "text", "showArrowHead"),
    RuleShowArrowTail: (rule) => new RuleCheckBoxComponent(rule, "text", "showArrowTail"),
    RuleFillColor: (rule) => new RuleColorComponent(rule, "text", "fillColor"),
    RuleInvisibleInOperation: (rule) => new RuleCheckBoxComponent(rule, "text", "invisibleInOperation"),
    RuleDisabled: (rule) => new RuleCheckBoxComponent(rule, "text", "disabled", undefined, false),
    RulePolylineSmootherize: (rule) => new RuleCheckBoxComponent(rule, "text", "smootherize"),
    RulePolylineFill: (rule) => new RuleCheckBoxComponent(rule, "text", "fill"),
    RulePolylineClosed: (rule) => new RuleCheckBoxComponent(rule, "text", "closed"),
    RulePolylineArrowLength: (rule) => new RuleInputComponent(rule, "text", "arrowLength", "number"),
    RulePolylineArrowWidth: (rule) => new RuleInputComponent(rule, "text", "arrowWidth", "number"),
    RuleFontSize: (rule) => new RuleChoicesComponent(rule, "style", "fontSize", "number", Object.fromEntries(FontsData.g_fontSizes.map((n) => [`${n}`, `${n}`]))),
    RuleText: (rule) => new RuleInputComponent(rule, "text", "text", "string"),
    RuleWrapWord: (rule) => new RuleCheckBoxComponent(rule, "text", "wrapWord"),
    RuleTransparent: (rule) => new RuleCheckBoxComponent(rule, "text", "transparent"),
    RuleAlarmBorder: (rule) => new RuleCheckBoxComponent(rule, "text", "alarmBorder"),
    RuleArcAngleStart: (rule) => new RuleInputComponent(rule, "text", "angleStart", "number"),
    RuleArcAngleRange: (rule) => new RuleInputComponent(rule, "text", "angleRange", "number"),
    RuleArcShowRadius: (rule) => new RuleChoicesComponent(rule, "text", "showRadius", "string", {
        None: "none",
        Radius: "radius",
        Secant: "secant",
    }),
    RuleXAlign: (rule) => new RuleChoicesComponent(rule, "text", "horizontalAlign", "string", {
        Left: "flex-start",
        Center: "center",
        Right: "flex-end",
    }),
    RuleYAlign: (rule) => new RuleChoicesComponent(rule, "text", "verticalAlign", "string", {
        Top: "flex-start",
        Middle: "center",
        Bottom: "flex-end",
    }),
    RuleSlideButtonBoxWidth: (rule) => new RuleInputComponent(rule, "text", "boxWidth", "number"),
    RuleShowUnit: (rule) => new RuleCheckBoxComponent(rule, "text", "showUnit"),
    RuleChoiceButtonUseChannelItems: (rule) => new RuleCheckBoxComponent(rule, "text", "useChannelItems"),
    RuleBooleanButtonUsePictures: (rule) => new RuleCheckBoxComponent(rule, "text", "usePictures"),
    RuleBooleanButtonShowLED: (rule) => new RuleCheckBoxComponent(rule, "text", "showLED"),
    RuleLEDBit: (rule) => new RuleInputComponent(rule, "text", "bit", "number"),
    RuleLEDText: (rule) => new RuleInputComponent(rule, "text", "ruleText", "string"),
    RuleLEDOffText: (rule) => new RuleInputComponent(rule, "text", "offText", "string"),
    RuleLEDOnText: (rule) => new RuleInputComponent(rule, "text", "onText", "string"),
    RuleLEDFallbackColor: (rule) => new RuleColorComponent(rule, "text", "fallbackColor"),
    RuleChoiceButtonUnselectedBackgroundColor: (rule) => new RuleColorComponent(rule, "text", "unselectedBackgroundColor"),
    RuleChoiceButtonSelectedBackgroundColor: (rule) => new RuleColorComponent(rule, "text", "selectedBackgroundColor"),
    RuleCheckBoxSize: (rule) => new RuleInputComponent(rule, "text", "size", "number"),
    RuleSlideButtonBoxRatio: (rule) => new RuleInputComponent(rule, "text", "boxRatio", "number"),
    RuleContainerColor: (rule) => new RuleColorComponent(rule, "text", "containerColor"),
    RuleHighlightBackgroundColor: (rule) => new RuleColorComponent(rule, "text", "highlightBackgroundColor"),
    RuleMaxPvValue: (rule) => new RuleInputComponent(rule, "text", "maxPvValue", "number"),
    RuleMinPvValue: (rule) => new RuleInputComponent(rule, "text", "minPvValue", "number"),
    RuleUsePvLimits: (rule) => new RuleCheckBoxComponent(rule, "text", "usePvLimits"),
    RuleDirection: (rule) => new RuleChoicesComponent(rule, "text", "direction", "string", {
        Horizontal: "horizontal",
        Vertical: "vertical",
    }),
    RuleShowPvValue: (rule) => new RuleCheckBoxComponent(rule, "text", "showPvValue"),
    RuleStepSize: (rule) => new RuleInputComponent(rule, "text", "stepSize", "number"),
    RuleUseLogScale: (rule) => new RuleCheckBoxComponent(rule, "text", "displayScale", { checked: "Log10", unchecked: "Linear" }),
    RuleMeterAngleRange: (rule) => new RuleInputComponent(rule, "text", "angleRange", "number"),
    RuleMeterPointerColor: (rule) => new RuleColorComponent(rule, "text", "pointerColor"),
    RuleMeterPointerLengthPercentage: (rule) => new RuleInputComponent(rule, "text", "pointerLengthPercentage", "number"),
    RuleMeterPointerThickness: (rule) => new RuleInputComponent(rule, "text", "pointerThickness", "number"),
    RuleMeterLabelPositionPercentage: (rule) => new RuleInputComponent(rule, "text", "labelPositionPercentage", "number"),
    RuleTankShowLabels: (rule) => new RuleCheckBoxComponent(rule, "text", "showLabels"),
    RuleThermometerBulbDiameter: (rule) => new RuleInputComponent(rule, "text", "bulbDiameter", "number"),
    RuleThermometerTubeWidth: (rule) => new RuleInputComponent(rule, "text", "tubeWidth", "number"),
    RuleLEDShape: (rule) => new RuleChoicesComponent(rule, "text", "shape", "string", {
        Round: "round",
        Square: "square",
    }),
    RuleLEDMultiStateFallbackText: (rule) => new RuleInputComponent(rule, "text", "fallbackText", "string"),
    RuleByteMonitorBitStart: (rule) => new RuleInputComponent(rule, "text", "bitStart", "number"),
    RuleByteMonitorBitLength: (rule) => new RuleInputComponent(rule, "text", "bitLength", "number"),
    RuleByteMonitorSequence: (rule) => new RuleChoicesComponent(rule, "text", "sequence", "string", {
        Positive: "positive",
        Reverse: "reverse",
    }),
    RuleRectangleCornerWidth: (rule) => new RuleInputComponent(rule, "text", "cornerWidth", "number"),
    RuleRectangleCornerHeight: (rule) => new RuleInputComponent(rule, "text", "cornerHeight", "number"),
    RulePictureOpacity: (rule) => new RuleInputComponent(rule, "text", "opacity", "number"),
    RulePictureStretchToFit: (rule) => new RuleCheckBoxComponent(rule, "text", "stretchToFit"),
    RuleMediaDefaultFileName: (rule) => new RuleInputComponent(rule, "text", "fileName", "string"),
    // the widget has these colors in its items, see BaseWidget.calcRuleItemColor()
    RuleItem0Color: (rule) => new RuleColorComponent(rule, "text", "item0Color", 0),
    RuleItem1Color: (rule) => new RuleColorComponent(rule, "text", "item1Color", 1),
    RuleOutlineColor: (rule) => new RuleColorComponent(rule, "style", "outlineColor"),
    RuleOutlineStyle: (rule) => new RuleChoicesComponent(rule, "style", "outlineStyle", "string", {
        Solid: "solid",
        None: "none",
    }),
    RuleOutlineWidth: (rule) => new RuleInputComponent(rule, "style", "outlineWidth", "number"),
    RuleEmbeddedDisplaySelectTabIndex: (rule) => new RuleEmbeddedDisplaySelectTabIndex(rule),
};
