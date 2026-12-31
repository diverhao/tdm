const place = { "style.left": "X", "style.top": "Y", "style.width": "Width", "style.height": "Height", "style.transform": "Angle" };
const colors = {
    "style.backgroundColor": "Background Color", "style.color": "Text Color",
    "style.borderColor": "Border Color", "style.borderWidth": "Border Width",
};
const line = { "text.lineColor": "Line Color", "text.lineWidth": "Line Width" };
const arrows = {
    "text.showArrowHead": "Show Arrow Head", "text.showArrowTail": "Show Arrow Tail", "text.arrowLength": "Arrow Length", "text.arrowWidth": "Arrow Width",
};
const limits = { "text.usePvLimits": "Use Channel Limit", "text.minPvValue": "Min Channel Value", "text.maxPvValue": "Max Channel Value" };
const outline = { "style.outlineColor": "Outline Color", "style.outlineWidth": "Outline Width", "style.outlineStyle": "Outline Style" };
const fontSize = { "style.fontSize": "Font Size" };
const alignment = { "text.horizontalAlign": "Horizontal Align", "text.verticalAlign": "Vertical Align" };
const wrapWord = { "text.wrapWord": "Wrap Word" };
const showUnit = { "text.showUnit": "Show Unit" };
const useChannelItems = { "text.useChannelItems": "Use Channel Items" };
const bit = { "text.bit": "Bit" };
const fallbackColor = { "text.fallbackColor": "Fallback Color" };
/** Off and on, or the first two states of a multi-state LED */
const itemColors = { "itemColors.0": "Item 0 Color", "itemColors.1": "Item 1 Color" };
/** The label in both states or only in one of them */
const stateLabels = { "text.ruleText": "Text", "text.offText": "Off Text", "text.onText": "On Text" };
const visibility = { "text.alarmBorder": "Alarm Border", "text.invisibleInOperation": "Invisible in Operation" };
/** Only widgets that the user operates */
const control = { ...visibility, "text.disabled": "Disabled" };

/**
 * The settings that a rule can change in TDM, by the type of the widget: "style.left" is the rule "X".
 *
 * These are the names in the rule classes of the widgets, which belong to the renderer process.
 */
export const bobRuleNames: Record<string, Record<string, string>> = {
    ActionButton: { ...place, ...colors, ...fontSize, ...wrapWord, ...control, "text.horizontalAlign": "Horizontal Align", "text.text": "Text" },
    Arc: {
        ...place, ...line, ...arrows, ...visibility,
        "text.lineStyle": "Line Style", "text.fillColor": "Fill Color", "text.fill": "Fill",
        "text.angleStart": "Angle Start", "text.angleRange": "Angle Range", "text.showRadius": "Show Radius",
    },
    BooleanButton: {
        ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...useChannelItems, ...bit, ...fallbackColor, ...outline, ...control,
        "text.usePictures": "Use Pictures", "text.showLED": "Show LED", ...stateLabels, ...itemColors,
    },
    ByteMonitor: {
        ...place, ...colors, ...fontSize, ...wrapWord, ...line, ...fallbackColor, ...itemColors, ...visibility,
        "text.direction": "Direction", "text.shape": "Shape", "text.bitStart": "Bit Start", "text.bitLength": "Bit Length", "text.sequence": "Sequence",
    },
    CheckBox: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...bit, ...control, "text.text": "Label", "text.size": "Box Size" },
    ChoiceButton: {
        ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...useChannelItems, ...control,
        "text.selectedBackgroundColor": "Selected BG Color", "text.unselectedBackgroundColor": "Unselected BG Color",
    },
    ComboBox: { ...place, ...colors, ...fontSize, ...useChannelItems, ...control },
    EmbeddedDisplay: { ...place, "text.transparent": "Transparent" },
    LED: {
        ...place, ...colors, ...fontSize, ...wrapWord, ...useChannelItems, ...line, ...bit, ...fallbackColor, ...visibility,
        "text.shape": "Shape", ...stateLabels, ...itemColors,
    },
    LEDMultiState: {
        ...place, ...colors, ...fontSize, ...wrapWord, ...line, ...fallbackColor, ...itemColors, ...visibility,
        "text.shape": "Shape", "text.fallbackText": "Fallback Text",
    },
    Label: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...visibility, "text.text": "Text" },
    Media: { ...place, ...colors, ...visibility, "text.opacity": "Picture Opacity", "text.stretchToFit": "Pic Stretch to Fit", "text.fileName": "Default File Name" },
    Meter: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...showUnit, ...limits, ...visibility, "text.showPvValue": "Show Channel Value", "text.pointerColor": "Pointer Color" },
    Polyline: {
        ...place, ...line, ...arrows, ...visibility,
        "text.lineStyle": "Line Style", "text.fillColor": "Fill Color", "text.fill": "Fill", "text.smootherize": "Smootherize", "text.closed": "Closed",
    },
    RadioButton: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...useChannelItems, ...control, "text.boxWidth": "Box Width" },
    Rectangle: {
        ...place, ...line, ...visibility,
        "text.lineStyle": "Line Style", "text.fillColor": "Fill Color", "text.fill": "Fill", "text.cornerWidth": "Corner Width", "text.cornerHeight": "Corner Height",
    },
    ScaledSlider: {
        ...place, ...colors, ...fontSize, ...showUnit, ...limits, ...outline, ...control,
        "text.usePvLimits": "Use Channel Limits", "text.showPvValue": "Show Channel Value", "text.stepSize": "Step Size",
    },
    SlideButton: {
        ...place, ...colors, ...fontSize, ...useChannelItems, ...bit, ...fallbackColor, ...itemColors, ...control,
        "text.text": "Label", "text.boxWidth": "Box Width",
    },
    Spinner: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...showUnit, ...control, "text.stepSize": "Step Size" },
    Symbol: {
        ...place, ...colors, ...fontSize, ...wrapWord, ...visibility,
        "text.opacity": "Picture Opacity", "text.stretchToFit": "Pic Stretch to Fit", "text.fileName": "Default File Name", "text.showPvValue": "Show Channel Value",
    },
    Tank: {
        ...place, ...colors, ...fontSize, ...limits, ...visibility,
        "text.displayScale": "Use Log Scale", "text.fillColor": "Water Color", "text.containerColor": "Tank Color", "text.showLabels": "ShowLabels",
    },
    TextEntry: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...showUnit, ...control, "text.highlightBackgroundColor": "Highlight BG Color" },
    TextSymbol: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...visibility },
    TextUpdate: { ...place, ...colors, ...fontSize, ...alignment, ...wrapWord, ...showUnit, ...visibility },
    Thermometer: {
        ...place, ...colors, ...fontSize, ...limits, ...visibility, "text.displayScale": "Use Log Scale", "text.fillColor": "Mercury Color",
        "text.containerColor": "Tube Color", "text.showLabels": "ShowLabels", "text.bulbDiameter": "Bulb Diameter", "text.tubeWidth": "Tube Width",
    },
};
