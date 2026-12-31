import { v4 as uuidv4 } from "uuid";
import { stripIaDeclaration } from "../../common/Epics";
import { Log } from "../../common/Log";
import { Macros } from "../../common/Macros";
import { fitBobPicture } from "./fitBobPicture";
import { BobExpressionParser } from "./BobExpressionParser";
import { numberSettingNames, settingNames } from "./BobMacroReplacer";
import { bobRuleNames } from "./bobRuleNames";
import { addTerms, andTerms, chooseTerm, compareTerms, constantTerm, isKnownTerm, macroTerm, multiplyTerms, truthOf, type_pvUse, type_term } from "./bobTerms";
import { convertBobPvName } from "./convertBobPvName";

type type_bobJson = Record<string, any>;
type type_widgetTdl = Record<string, any>;
type type_ruleTdl = { boolExpression: string; propertyName: string; propertyValue: string; id: string };

/**
 * The value of a property if a condition is true: an XML element, or an expression that calculates it. If this is a macro,
 * its value is mostly known here.
 */
type type_case = { condition: type_term; value: unknown; calculated?: type_term; knownValue?: unknown };
type type_rule = { name: string; property: string; pvNames: string[]; cases: type_case[]; isKnown: type_term[] };

/** What a case changes in the TDL: numbers, texts and booleans, or the expression of a number */
type type_changes = Record<string, string | number | boolean>;

/** The number that a macro stands for, and all settings of the widget with this number */
type type_knownNumber = { number: number; settings: type_changes };

/**
 * Whether a widget is shown, and what changes this: the last change whose condition is true counts. Each rule has its
 * own changes, because a condition needs all its PVs.
 */
type type_visibility = { isVisible: boolean; changes: { condition: string; isShown: boolean }[] };

const invisibleSetting = "text.invisibleInOperation";

/** Not a property of Phoebus. It is only there while a rule for the text color is converted. */
const textColorMark = "keeps_text_color";

/** Values that show whether a property has any effect in TDM */
const samples = [
    // one of these colors can be read on every other color, see BobPropertyConverter.visibleTextColor()
    { color: [{ "$": { red: "1", green: "2", blue: "3" } }] }, { color: [{ "$": { red: "254", green: "253", blue: "252" } }] }, "true", "false", "1", "2", "9",
];

/**
 * Numbers that show how the settings in TDM follow from a property: the first two that are not the number in the file.
 * A minimum above the maximum is ignored, and a rectangle only consists of its line if this is too thick.
 */
const getSampleNumbers = (type: string, property: string): number[] => {
    if (property === "minimum") return [-1001, -3003, -5005];
    return type === "rectangle" && property === "line_width" ? [1, 2, 4] : [1001, 3003, 5005];
};

/** The text of these widgets has a color that can be read in each state. It depends on several properties at once. */
const stateTextTypes = ["BooleanButton", "LED", "LEDMultiState"];
const stateTextProperties = /^(foreground_color|fallback_color|off_color|on_color|states\[[01]\]\.color|labels_from_pv|show_led|bit)$/;
/** Each combination of rules becomes some rules of TDM. */
const maxCombinations = 100;

/** An EmbeddedDisplay cannot be made invisible, but a rule can move it to where nobody sees it. */
const farAway = "-100000";

/** Properties that are true or false */
const booleanProperties = new Set([
    "visible", "enabled", "transparent", "border_alarm_sensitive", "wrap_words", "show_units", "show_value", "show_scale", "show_led",
    "items_from_pv", "labels_from_pv", "limits_from_pv",
]);

/** Names of properties that Phoebus still accepts in rules */
const oldPropertyNames: Record<string, Record<string, string>> = {
    embedded: { opi_file: "file" },
    group: { border_color: "foreground_color" },
    polyline: { background_color: "line_color" },
    tank: { color_fillbackground: "empty_color" },
    textupdate: { enabled: "visible" },
};

/**
 * Converts the rules of Phoebus.
 *
 * A rule of Phoebus belongs to one property and has a list of expressions. The first one that is true gives the value,
 * otherwise the property has the value in the file, also if a PV is not connected or an expression cannot be calculated.
 * In TDM each expression is a rule of its own, all rules that are true are applied, and the last one wins. A rule is
 * false while one of the PVs in its condition is missing, unless the condition asks for "undefined".
 */
export class BobRuleConverter {
    /** Where the widgets were when their rules were converted. Groups and templates move their widgets afterwards. */
    private static readonly placesOfRules = new WeakMap<type_widgetTdl, { left: number; top: number }>();

    // ------------------------- rules of a widget -------------------------

    /**
     * Add the rules of a widget to its TDL. Rules that TDM cannot have are reported in the log.
     *
     * @param convertWidget converts the same widget with another value of a property. The settings that are different
     *                      then are the ones that the rule changes.
     */
    static addRules = (bobWidgetJson: type_bobJson, widgetTdl: type_widgetTdl, convertWidget: (bobWidgetJson: type_bobJson) => type_widgetTdl) => {
        const isEmbeddedDisplay = widgetTdl["type"] === "EmbeddedDisplay";
        // TDM would write something else than Phoebus, so no rule must enable it
        const isAlwaysDisabled = widgetTdl["text"]?.["disabled"] === true;
        const rules = this.readRules(bobWidgetJson).filter(({ property }) => !(isAlwaysDisabled && property === "enabled"));
        const rulesTdl: type_ruleTdl[] = [...widgetTdl["rules"]];
        const settings = this.getSettings(widgetTdl);
        const ruleNames = bobRuleNames[widgetTdl["type"]];
        const labelRuleNames: Record<string, string | undefined> = { off_label: ruleNames?.["text.offText"], on_label: ruleNames?.["text.onText"] };
        const labels: Record<string, type_ruleTdl[]> = { off_label: [], on_label: [] };
        // With a rule for this property it was converted as an enabled one, see BobPropertyConverter. If the file says that
        // it is disabled, only a rule that TDM can have enables it.
        const isControl = ruleNames?.["text.disabled"] !== undefined;
        if (isControl && this.hasRuleFor(bobWidgetJson, "enabled") && !this.isTrue(bobWidgetJson["enabled"]?.[0])) {
            widgetTdl["text"]["disabled"] = true;
        }
        for (const rule of rules) {
            if (isEmbeddedDisplay && ["file", "visible"].includes(rule.property)) {
                continue;
            }
            try {
                const labelRuleName = labelRuleNames[rule.property];
                if (labelRuleName !== undefined) {
                    labels[rule.property].push(...this.convertStateLabel(rule, labelRuleName));
                } else {
                    rulesTdl.push(...this.convertRule(rule, bobWidgetJson, widgetTdl, settings, convertWidget));
                }
            } catch (e) {
                this.report(rule.name, bobWidgetJson, e);
            }
        }
        if (stateTextTypes.includes(widgetTdl["type"])) {
            const hasTextRules = rulesTdl.slice(widgetTdl["rules"].length).some(({ propertyName }) => propertyName === "Text Color");
            rulesTdl.push(...this.combineTextColors(rules, bobWidgetJson, widgetTdl, convertWidget, hasTextRules));
        }
        const labelRules = this.addStateLabels(widgetTdl, labels["off_label"], labels["on_label"]);
        const hasLineBreak = widgetTdl["type"] === "BooleanButton" && labelRules.some(({ propertyValue }) => propertyValue.includes("\n"));
        if (hasLineBreak) {
            // see BobPropertyConverter.wrapButtonTexts(), which only knows the labels in the file
            widgetTdl["text"]["wrapWord"] = false;
        }
        widgetTdl["rules"] = [...rulesTdl.filter(({ propertyName }) => !(hasLineBreak && propertyName === "Wrap Word")), ...labelRules];
        if (widgetTdl["type"] === "Media") {
            widgetTdl["rules"] = fitBobPicture(widgetTdl["style"], widgetTdl["rules"]);
        }
        this.placesOfRules.set(widgetTdl, { left: widgetTdl["style"]["left"], top: widgetTdl["style"]["top"] });
        if (isEmbeddedDisplay) {
            this.addFileRules(rules.filter(({ property }) => property === "file"), bobWidgetJson, widgetTdl, convertWidget);
            this.hideWith(this.getVisibility(bobWidgetJson, rules), widgetTdl);
        }
    };

    /** Tell the user which rules are missing in the display. */
    static report = (ruleName: string, bobWidgetJson: type_bobJson, reason: unknown) => {
        const type = bobWidgetJson["$"]?.["type"] ?? "display";
        const reasonText = reason instanceof Error ? reason.message : `${reason}`;
        Log.warn("Skip converting rule", `"${ruleName}"`, "of Phoebus widget", type, `"${this.textOf(bobWidgetJson["name"]?.[0])}":`, reasonText);
    };

    private static convertRule = (
        rule: type_rule,
        bobWidgetJson: type_bobJson,
        widgetTdl: type_widgetTdl,
        settings: type_changes,
        convertWidget: (bobWidgetJson: type_bobJson) => type_widgetTdl,
    ): type_ruleTdl[] => {
        if (rule.property === "enabled") {
            return this.convertEnabledRule(rule, bobWidgetJson, widgetTdl);
        }
        const convertProperty = (value: unknown) => {
            const convertedTdl = this.convertWithValues([{ rule, value }], bobWidgetJson, widgetTdl, convertWidget);
            return { changes: this.getChanges(settings, convertedTdl), stateRules: convertedTdl["rules"] as type_ruleTdl[] };
        };
        const numberInFile = parseFloat(this.textOf(bobWidgetJson[rule.property]?.[0]));
        // the number in the file would change nothing
        const sampleNumbers = getSampleNumbers(bobWidgetJson["$"]?.["type"], rule.property).filter((number) => number !== numberInFile);
        // The converter itself writes rules for a widget that looks different in each state, e.g. for the text color of an LED.
        const stateRulesInFile: type_ruleTdl[] = widgetTdl["rules"];
        const convertCalculated = (ruleCase: type_case) => {
            const known = ruleCase.knownValue === undefined ? undefined : convertProperty(ruleCase.knownValue);
            const knownNumber = known && { number: Number(ruleCase.knownValue), settings: { ...settings, ...known.changes } };
            const changes = this.getChangesOfCase(ruleCase, sampleNumbers, (value) => convertProperty(value).changes, knownNumber);
            return { changes: { ...known?.changes, ...changes }, stateRules: known?.stateRules ?? stateRulesInFile };
        };
        const cases = rule.cases.map((ruleCase) => ({
            condition: ruleCase.condition,
            ...(this.hasFixedValue(ruleCase) ? convertProperty(ruleCase.value) : convertCalculated(ruleCase)),
        }));

        const ruleNames = bobRuleNames[widgetTdl["type"]] ?? {};
        const isStateChanged = (stateRules: type_ruleTdl[], propertyName: string) => (
            this.describeRules(stateRules, propertyName) !== this.describeRules(stateRulesInFile, propertyName)
        );
        const getChangedNames = ({ changes, stateRules }: { changes: type_changes; stateRules: type_ruleTdl[] }) => (
            [...Object.keys(changes), ...Object.keys(ruleNames).filter((name) => isStateChanged(stateRules, ruleNames[name]))]
        );
        const names = [...new Set(cases.flatMap(getChangedNames))];
        if (names.length === 0 && samples.every((value) => getChangedNames(convertProperty(value)).length === 0)) {
            throw new Error(`TDM does not have the property "${rule.property}"`);
        }
        if (names.length > 0 && names.every((name) => ruleNames[name] === undefined)) {
            throw new Error(`TDM has no rule for "${rule.property}"`);
        }
        // the text must not get a color for the third state of an LED, if the LED itself does not get the one of this state
        if (names.some((name) => name.startsWith("itemColors.") && ruleNames[name] === undefined) && rule.property.startsWith("states[")) {
            throw new Error(`TDM has no rule for "${rule.property}"`);
        }

        const result: type_ruleTdl[] = [];
        for (const name of names.filter((name) => ruleNames[name] !== undefined)) {
            const present = settings[name];
            const values = cases.map(({ changes }) => changes[name] ?? present);
            if (typeof present === "boolean") {
                // one rule for the opposite is enough
                const isOpposite = cases.reduceRight((otherwise, { condition }, index) => (
                    chooseTerm(condition, constantTerm(values[index] !== present), otherwise)
                ), constantTerm(false));
                result.push(...this.createRules(isOpposite, ruleNames[name], `${!present}`, rule));
                continue;
            }
            const rulesOfSetting: type_ruleTdl[] = [];
            for (const [index, { condition, stateRules }] of [...cases.entries()].reverse()) {
                // the value in the file is only needed instead of the value of a rule before this one
                if (values[index] !== present || isStateChanged(stateRules, ruleNames[name]) || rulesOfSetting.length > 0) {
                    const ownRules = this.createRules(condition, ruleNames[name], this.convertValue(name, values[index]), rule);
                    // the last rule wins, so this one also hides the rules for the states in the file
                    const stateRulesOfSetting = stateRules.filter(({ propertyName }) => propertyName === ruleNames[name]);
                    rulesOfSetting.push(...ownRules, ...ownRules.flatMap(({ boolExpression }) => stateRulesOfSetting.map((stateRule) => (
                        { ...stateRule, id: uuidv4(), boolExpression: this.joinConditions(boolExpression, stateRule.boolExpression) }
                    ))));
                }
            }
            result.push(...rulesOfSetting);
        }
        return result;
    };

    /** The widget as it is while these rules have set their properties. */
    private static convertWithValues = (
        changes: { rule: type_rule; value: unknown }[],
        bobWidgetJson: type_bobJson,
        widgetTdl: type_widgetTdl,
        convertWidget: (bobWidgetJson: type_bobJson) => type_widgetTdl,
    ): type_widgetTdl => {
        // the color of the text on an LED depends on whether there is a rule for its label
        const labelRules = (bobWidgetJson["rules"]?.[0]?.["rule"] ?? []).filter((ruleJson: type_bobJson) => ruleJson["$"]?.["prop_id"] === "off_label");
        // Phoebus adjusts the color of this text when the LED gets a value, and shows the one of a rule as it is. If the rule
        // looks at the same PV, both happen at once.
        const nameOf = (pvName: string) => stripIaDeclaration(pvName).replace(/^ca:\/\//, "");
        const ownPvName = nameOf(widgetTdl["channelNames"]?.[0] ?? "");
        const [textRule] = changes.map(({ rule }) => rule).filter(({ property }) => property === "foreground_color").slice(-1);
        const keepsTextColor = textRule !== undefined && textRule.pvNames.some((pvName) => nameOf(pvName) !== ownPvName);
        const changedJson = changes.reduce((json, { rule, value }) => this.setProperty(json, rule.property, value), bobWidgetJson);
        return convertWidget({ ...changedJson, rules: [{ rule: labelRules }], [textColorMark]: keepsTextColor });
    };

    /**
     * The color of the text while several rules change something that it depends on, for example the colors of an LED for on
     * and for off. Each of these rules alone was converted as if the other properties had their values in the file.
     *
     * @param hasTextRules one of these rules alone changes this color
     * @returns nothing if the color is always the one in the file
     */
    private static combineTextColors = (
        rules: type_rule[],
        bobWidgetJson: type_bobJson,
        widgetTdl: type_widgetTdl,
        convertWidget: (bobWidgetJson: type_bobJson) => type_widgetTdl,
        hasTextRules: boolean,
    ): type_ruleTdl[] => {
        const describeText = ({ style, rules }: type_widgetTdl) => `${style["color"]} ${this.describeRules(rules, "Text Color")}`;
        let isChanged = hasTextRules;
        const colorRules = rules.filter(({ property, cases }) => stateTextProperties.test(property) && cases.every(this.hasFixedValue));
        if (colorRules.reduce((product, { cases }) => product * (cases.length + 1), 1) > maxCombinations) {
            this.report(colorRules.map(({ name }) => name).join(", "), bobWidgetJson, "too many combinations for the color of the text");
            return [];
        }
        // The last rule of TDM that is true wins. So the first case of a rule comes after its other cases, and all of them come
        // after the combinations without this rule.
        const combinations = colorRules.reduce<{ rule: type_rule; condition: type_term; value: unknown }[][]>((others, rule) => (
            others.flatMap((other) => [other, ...[...rule.cases].reverse().map(({ condition, value }) => [...other, { rule, condition, value }])])
        ), [[]]);
        const textRules = combinations.filter(({ length }) => length > 1).flatMap((combination) => {
            const conditions = combination.map(({ rule, condition }) => this.whenKnown(condition, rule).text);
            if (conditions.includes("false")) return [];
            const convertedTdl = this.convertWithValues(combination, bobWidgetJson, widgetTdl, convertWidget);
            isChanged ||= describeText(convertedTdl) !== describeText(widgetTdl);
            const boolExpression = conditions.reduce(this.joinConditions);
            const createRule = (expression: string, propertyValue: string): type_ruleTdl => ({ boolExpression: expression, propertyName: "Text Color", propertyValue, id: uuidv4() });
            return [
                createRule(boolExpression, convertedTdl["style"]["color"]),
                ...convertedTdl["rules"].filter(({ propertyName }: type_ruleTdl) => propertyName === "Text Color")
                    .map((stateRule: type_ruleTdl) => createRule(this.joinConditions(boolExpression, stateRule.boolExpression), stateRule.propertyValue)),
            ];
        });
        return isChanged ? textRules : [];
    };

    /** The property of a rule can also be a part of a state of a multi-state LED: "states[0].color" */
    private static setProperty = (bobWidgetJson: type_bobJson, property: string, value: unknown): type_bobJson => {
        const [, stateIndex, name] = /^states\[(\d+)\]\.(\w+)$/.exec(property) ?? [];
        if (name === undefined) return { ...bobWidgetJson, [property]: [value] };
        const states: type_bobJson[] = bobWidgetJson["states"]?.[0]?.["state"] ?? [];
        return { ...bobWidgetJson, states: [{ state: states.map((state, index) => (index === Number(stateIndex) ? { ...state, [name]: [value] } : state)) }] };
    };

    /** The value is not calculated from a number, so the widget can be converted with it. */
    private static hasFixedValue = ({ value, calculated }: type_case) => calculated === undefined || (calculated.type === "text" && value !== undefined);

    private static describeRules = (rules: type_ruleTdl[], propertyName: string): string => (
        JSON.stringify(rules.filter((rule) => rule.propertyName === propertyName).map(({ boolExpression, propertyValue }) => [boolExpression, propertyValue]))
    );

    private static joinConditions = (first: string, second: string): string => (
        first === "true" ? second : second === "true" ? first : `(${first}) and (${second})`
    );

    /** Each state has its own first-match list. An empty label is a valid override. */
    private static convertStateLabel = (rule: type_rule, ruleName: string): type_ruleTdl[] => {
        // the spaces around a label count
        const asLabel = (value: unknown) => ({ label: typeof value === "string" ? value : this.textOf(value) });
        if (rule.cases.some(({ value, calculated }) => calculated === undefined && /[[\]]/.test(asLabel(value).label))) {
            throw new Error("TDM takes a text in brackets for a PV");
        }
        return [...rule.cases].reverse().flatMap((item) => {
            const { label } = this.getChangesOfCase(item, [], asLabel);
            return this.createRules(item.condition, ruleName, String(label), rule);
        });
    };

    /**
     * The widget chooses the label of its present state. This is not a part of the condition: the bit number can have a rule,
     * and in a rule a PV name such as [1] is a number.
     */
    private static addStateLabels = (widgetTdl: type_widgetTdl, off: type_ruleTdl[], on: type_ruleTdl[]): type_ruleTdl[] => {
        const sameLabels = off.length === on.length && off.every(({ boolExpression, propertyValue }, i) =>
            boolExpression === on[i].boolExpression && propertyValue === on[i].propertyValue
        );
        // e.g. two rules that read the same .DESC. Without a PV the widget is always off.
        if (sameLabels || !widgetTdl["channelNames"][0]) {
            return off.map((rule) => ({ ...rule, propertyName: bobRuleNames[widgetTdl["type"]]["text.ruleText"] }));
        }
        return [...off, ...on];
    };

    /** A control has the opposite setting in TDM, "disabled". */
    private static convertEnabledRule = (rule: type_rule, bobWidgetJson: type_bobJson, widgetTdl: type_widgetTdl): type_ruleTdl[] => {
        const ruleName = bobRuleNames[widgetTdl["type"]]?.["text.disabled"];
        if (ruleName === undefined) {
            throw new Error(`TDM has no rule for "${rule.property}"`);
        }
        if (rule.cases.some(({ calculated }) => calculated !== undefined && typeof calculated.constant !== "string")) {
            throw new Error("its value is neither true nor false");
        }
        const isEnabled = this.isTrue(bobWidgetJson["enabled"]?.[0]);
        const isOpposite = rule.cases.reduceRight((otherwise, { condition, value }) => (
            chooseTerm(condition, constantTerm(this.isTrue(value) !== isEnabled), otherwise)
        ), constantTerm(false));
        return this.createRules(isOpposite, ruleName, `${isEnabled}`, rule);
    };

    /** No rule if the condition is never true. */
    private static createRules = (condition: type_term, propertyName: string, propertyValue: string, rule: type_rule): type_ruleTdl[] => {
        const boolExpression = this.whenKnown(condition, rule, propertyValue).text;
        return boolExpression === "false" ? [] : [{ boolExpression, propertyName, propertyValue, id: uuidv4() }];
    };

    /**
     * Phoebus keeps the value in the file as long as a PV of the rule has no value.
     *
     * @param propertyValue TDM does not apply a rule if a PV in this text has no value
     */
    private static whenKnown = (condition: type_term, { pvNames, isKnown }: type_rule, propertyValue: string = ""): type_term => {
        return condition.constant === false ? condition : isKnown.reduceRight((result, term, pv) => (
            condition.isFalse.has(pv) || propertyValue.includes(`[${pvNames[pv]}]`) ? result : andTerms(term, result)
        ), condition);
    };

    /** The switch for the logarithmic scale is a check box. */
    private static convertValue = (name: string, value: string | number | boolean) => `${name === "text.displayScale" ? value === "Log10" : value}`;

    /** Whether the text of an LED has this color also if it cannot be read, see convertRule() */
    static keepsTextColor = (bobWidgetJson: type_bobJson): boolean => bobWidgetJson[textColorMark] === true;

    // ------------------------- reading a rule -------------------------

    static hasRuleFor = (bobWidgetJson: type_bobJson, propertyName: string): boolean => {
        return (bobWidgetJson["rules"]?.[0]?.["rule"] ?? []).some((ruleJson: type_bobJson) => ruleJson["$"]?.["prop_id"] === propertyName);
    };

    /** The rules of a widget that Phoebus can run. The others are reported. */
    private static readRules = (bobWidgetJson: type_bobJson): type_rule[] => {
        const result: type_rule[] = [];
        for (const ruleJson of bobWidgetJson["rules"]?.[0]?.["rule"] ?? []) {
            const name = ruleJson["$"]?.["name"] ?? "";
            try {
                result.push(this.readRule(ruleJson, name, bobWidgetJson));
            } catch (e) {
                this.report(name, bobWidgetJson, e);
            }
        }
        return result;
    };

    /**
     * From
     *
     *     {
     *         "$": { "name": "abc", "prop_id": "width", "out_exp": "false" },
     *         "exp": [{ "$": { "bool_exp": "pv0 > 3" }, "value": ["1500"] }],
     *         "pv_name": ["val1", { "_": "val2", "$": { "trigger": "false" }]
     *     }
     *
     * A rule with "out_exp" has an "expression" instead of the "value". TDM looks at all PVs all the time, also
     * at those that do not trigger the rule in Phoebus.
     */
    private static readRule = (ruleJson: type_bobJson, name: string, bobWidgetJson: type_bobJson): type_rule => {
        const { prop_id: propertyName = "", out_exp: isCalculated = "false" } = ruleJson["$"] ?? {};
        const property = oldPropertyNames[bobWidgetJson["$"]?.["type"]]?.[propertyName] ?? propertyName;
        const pvNames: string[] = (ruleJson["pv_name"] ?? ruleJson["pv"] ?? []).map((pvName: unknown) => {
            const bobName = this.textOf(pvName);
            const name = convertBobPvName(bobName);
            // a name is written in brackets, so only a calculation can have some. The labels of a local PV do not matter here.
            const nameInRule = name.includes("[") ? stripIaDeclaration(name) : name;
            const isCalculation = /^(=|eq:)/.test(bobName) && name !== bobName;
            if (name === "" || (/^=|[[\]]/.test(nameInRule) && !isCalculation)) throw new Error(`the PV name "${bobName}" cannot be used`);
            return nameInRule;
        });
        if (pvNames.length === 0) throw new Error("it has no PV");

        const expressions: string[] = [];
        const parse = (expression: string) => {
            expressions.push(expression);
            return BobExpressionParser.parse(expression, pvNames);
        };
        // TDM keeps a local Boolean PV as the number 1 or 0, its text in Phoebus is "true" or "false"
        const isBoolean = (pv: string) => /^\s*loc:[^<"]*<[^>]*boolean/i.test(this.textOf((ruleJson["pv_name"] ?? ruleJson["pv"])[Number(pv)]));
        const conditions: string[] = (ruleJson["exp"] ?? []).map((expJson: type_bobJson) => (
            (expJson["$"]?.["bool_exp"] ?? "").replace(/\bpvStr(\d+)\b/g, (text: string, pv: string) => (isBoolean(pv) ? `("true" if pvInt${pv} else "false")` : text))
        ));
        const readCases = (expJson: type_bobJson, index: number): type_case[] => {
            const condition = truthOf(parse(conditions[index]));
            const value = expJson["value"]?.[0] ?? "";
            if (`${isCalculated}`.toLowerCase() !== "true") {
                const macro = this.textOf(value);
                if (!settingNames.has(property) || !macro.includes("$")) return [{ condition, value }];
                // a rule of TDM can calculate a number when the display is open, everything else is filled in already
                if (numberSettingNames.has(property)) return [{ condition, value, calculated: macroTerm(macro), knownValue: expJson["known_value"]?.[0] }];
                Log.warn("Phoebus", `rule "${name}" of widget "${this.textOf(bobWidgetJson["name"]?.[0])}"`, `has the default for "${property}", it depends on a macro from outside`);
                return [{ condition, value: new Macros([], true).apply(macro) }];
            }
            const calculated = parse(this.textOf(expJson["expression"]?.[0] ?? value));
            if (calculated.type === "integer" && booleanProperties.has(property)) {
                // Phoebus takes 1 and 0 for true and false, and ignores any other number
                const isEqualTo = (number: number) => andTerms(condition, compareTerms(calculated, "==", constantTerm(number)));
                return [{ condition: isEqualTo(1), value: "true" }, { condition: isEqualTo(0), value: "false" }, { condition, value: bobWidgetJson[property]?.[0] }];
            }
            if (calculated.type === "integer" && calculated.pv !== undefined) {
                // This is pvSev0. In a text, its PV would give the name of the severity instead of the number.
                return [0, 1, 2, 3, 4].map((severity) => (
                    { condition: andTerms(condition, compareTerms(calculated, "==", constantTerm(severity))), value: `${severity}` }
                ));
            }
            if (calculated.type !== "boolean") return [{ condition, value: calculated.plainText, calculated }];
            return [{ condition: andTerms(condition, calculated), value: "true" }, { condition, value: "false" }];
        };
        const cases: type_case[] = [];
        for (const [index, expJson] of (ruleJson["exp"] ?? []).entries()) {
            try {
                cases.push(...readCases(expJson, index));
            } catch (e) {
                // Phoebus only fails when it comes to this expression, because none of the ones before it is true
                if (!(e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError)) throw e;
                this.report(name, bobWidgetJson, e);
                break;
            }
        }

        const contains = (expression: string, variable: string) => new RegExp(`\\b${variable}\\b`).test(expression);
        const getUse = (pv: number): type_pvUse => {
            if (conditions.some((condition) => contains(condition, `pvStr${pv}`))) return "text";
            return expressions.some((expression) => contains(expression, `pv(Int|Sev|LegacySev)?${pv}`)) ? "number" : "text";
        };
        return {
            name,
            property,
            pvNames,
            cases,
            isKnown: pvNames.map((pvName, pv) => isKnownTerm(pvName, pv, getUse(pv))),
        };
    };

    private static textOf = (element: unknown): string => {
        const text = typeof element === "object" && element !== null ? (element as Record<string, unknown>)["_"] : element;
        return typeof text === "string" ? text.trim() : "";
    };

    // ------------------------- settings in the TDL -------------------------

    /** All settings with their place in the TDL, for example "style.left" or "itemColors.1" */
    private static getSettings = (widgetTdl: type_widgetTdl): type_changes => {
        const result: type_changes = {};
        const collect = (place: string, value: unknown) => {
            if (typeof value === "object" && value !== null) {
                Object.entries(value).forEach(([name, item]) => collect(`${place}.${name}`, item));
            } else {
                result[place] = value as string | number | boolean;
            }
        };
        const { widgetKey, key, rules, ...settings } = widgetTdl;
        Object.entries(settings).forEach(([name, value]) => collect(name, value));
        return result;
    };

    private static getChanges = (settings: type_changes, widgetTdl: type_widgetTdl): type_changes => {
        return Object.fromEntries(Object.entries(this.getSettings(widgetTdl)).filter(([name, value]) => value !== settings[name]));
    };

    /** @param known without it, all settings have to follow from the number, otherwise only those that do are in the result */
    private static getChangesOfCase = (
        { value, calculated }: type_case,
        [first, second]: number[],
        convertProperty: (value: unknown) => type_changes,
        known?: type_knownNumber,
    ): type_changes => {
        if (calculated === undefined || calculated.type === "text") {
            if (value === undefined) throw new Error("its text cannot be calculated");
            return convertProperty(value);
        }
        // Two numbers tell how the setting follows from the property, for example the position with the offset of a line.
        const [firstChanges, secondChanges] = [convertProperty(`${first}`), convertProperty(`${second}`)];
        return Object.fromEntries(Object.entries(firstChanges).flatMap(([name, firstValue]) => {
            const secondValue = secondChanges[name];
            if (firstValue === `${first}` && calculated.pv !== undefined) return [[name, calculated.text]];
            if (typeof firstValue !== "number" || typeof secondValue !== "number") {
                if (known !== undefined) return [];
                throw new Error(`"${name}" cannot be calculated`);
            }
            const factor = (secondValue - firstValue) / (second - first);
            const offset = firstValue - factor * first;
            // e.g. the tube of a thermometer is only smaller if the widget is small
            if (known !== undefined && !(Math.abs(factor * known.number + offset - Number(known.settings[name])) < 1e-6)) return [];
            const product = factor === 1 ? calculated : multiplyTerms(constantTerm(factor), calculated);
            return [[name, (offset === 0 ? product : addTerms(product, "+", constantTerm(offset))).text]];
        }));
    };

    // ------------------------- files of an embedded display -------------------------

    /**
     * An embedded display with rules for its file has all these files on tabs that are not shown. A rule selects the tab.
     */
    private static addFileRules = (
        rules: type_rule[],
        bobWidgetJson: type_bobJson,
        widgetTdl: type_widgetTdl,
        convertWidget: (bobWidgetJson: type_bobJson) => type_widgetTdl,
    ) => {
        if (rules.length === 0) return;

        const displays: Record<string, any>[] = [];
        /** The index of the tab with this file, undefined for an empty name. An embedded display without a file shows nothing. */
        const getTabIndex = (tdl: type_widgetTdl): number | undefined => {
            const display = tdl["displays"]?.[0];
            if (!display?.["tdlFileName"]) return undefined;
            const index = displays.findIndex(({ tdlFileName }) => tdlFileName === display["tdlFileName"]);
            return index === -1 ? displays.push(display) - 1 : index;
        };

        const isVisible = getTabIndex(widgetTdl) !== undefined;
        let tabIndex = constantTerm(0);
        let changes: type_visibility["changes"] = [];
        for (const rule of rules) {
            try {
                if (rule.cases.some(({ calculated }) => calculated !== undefined)) throw new Error("the name of the file is calculated");
                if (rule.cases.some(({ condition }) => condition.constant === true)) {
                    // this rule always applies, so the ones before it never do
                    tabIndex = constantTerm(0);
                    changes = [];
                }
                let hides = constantTerm(false);
                let shows = constantTerm(false);
                for (const { condition: isTrue, value } of [...rule.cases].reverse()) {
                    const condition = this.whenKnown(isTrue, rule);
                    const index = getTabIndex(convertWidget({ ...bobWidgetJson, file: [value], rules: undefined }));
                    hides = chooseTerm(condition, constantTerm(index === undefined), hides);
                    shows = chooseTerm(condition, constantTerm(index !== undefined), shows);
                    if (index !== undefined) tabIndex = chooseTerm(condition, constantTerm(index), tabIndex);
                }
                // what is like that in the file needs no change, unless a rule before this one has changed it
                const isChanged = changes.some((change) => change.isShown !== isVisible);
                changes = [
                    ...changes,
                    ...(isVisible || isChanged ? this.createChanges([hides], false) : []),
                    ...(!isVisible || isChanged ? this.createChanges([shows], true) : []),
                ];
            } catch (e) {
                this.report(rule.name, bobWidgetJson, e);
            }
        }
        if (displays.length > 0) widgetTdl["displays"] = displays;
        if (displays.length > 1) {
            widgetTdl["text"]["showTab"] = false;
            widgetTdl["rules"].push({ boolExpression: "true", propertyName: "Select Tab Index", propertyValue: tabIndex.text, id: uuidv4() });
        }
        this.hideWith({ isVisible, changes }, widgetTdl);
    };

    // ------------------------- groups, tabs and templates -------------------------

    /**
     * A group, the tabs and a template have no rules in TDM. A rule that hides them has to hide all widgets inside.
     * The same holds for a widget that becomes several ones in TDM.
     *
     * @param widgetsTdl the widget and all widgets inside
     */
    static addContainerRules = (bobWidgetJson: type_bobJson, widgetsTdl: type_widgetTdl[]) => {
        const rules = this.readRules(bobWidgetJson);
        const visibility = this.getVisibility(bobWidgetJson, rules);
        const shownTypes = [...new Set(widgetsTdl.filter((widgetTdl) => !this.hideWith(visibility, widgetTdl)).map((widgetTdl) => widgetTdl["type"]))];
        for (const { name, property } of rules) {
            if (property !== "visible") {
                this.report(name, bobWidgetJson, `TDM has no rule for "${property}"`);
            } else if (shownTypes.length > 0) {
                this.report(name, bobWidgetJson, `it does not hide ${shownTypes.join(", ")}`);
            }
        }
    };

    /** Whether a widget is visible or enabled. Everything else, for example a macro, is true, the default of these properties. */
    private static isTrue = (element: unknown) => !["false", "no", "0"].includes(this.textOf(element).toLowerCase());

    private static getVisibility = (bobWidgetJson: type_bobJson, rules: type_rule[]): type_visibility => {
        const isVisible = this.isTrue(bobWidgetJson["visible"]?.[0]);
        const conditions = rules
            .filter(({ property }) => property === "visible")
            .map((rule) => this.whenKnown(rule.cases.reduceRight((otherwise, { condition, value }) => (
                chooseTerm(condition, constantTerm(this.isTrue(value) !== isVisible), otherwise)
            ), constantTerm(false)), rule));
        return { isVisible, changes: this.createChanges(conditions, !isVisible) };
    };

    /** A change for each condition that can be true */
    private static createChanges = (conditions: type_term[], isShown: boolean): type_visibility["changes"] => (
        conditions.filter(({ constant }) => constant !== false).map(({ text }) => ({ condition: text, isShown }))
    );

    /**
     * Hide a widget together with the widget around it.
     *
     * @returns false if a rule cannot hide this type of widget
     */
    private static hideWith = ({ isVisible, changes }: type_visibility, widgetTdl: type_widgetTdl): boolean => {
        if (isVisible && changes.length === 0) return true;

        const isEmbeddedDisplay = widgetTdl["type"] === "EmbeddedDisplay";
        const propertyName = isEmbeddedDisplay ? "X" : bobRuleNames[widgetTdl["type"]]?.[invisibleSetting];
        const [hidden, shown] = isEmbeddedDisplay ? [farAway, `${widgetTdl["style"]["left"]}`] : ["true", "false"];
        const createRule = (boolExpression: string, propertyValue: string): type_ruleTdl => ({ boolExpression, propertyName, propertyValue, id: uuidv4() });
        if (propertyName === undefined) {
            if (!isVisible) widgetTdl["text"]["invisibleInOperation"] = true;
            return changes.length === 0 || this.isContainerWithoutLook(widgetTdl);
        }
        const ownRules: type_ruleTdl[] = widgetTdl["rules"].filter((rule: type_ruleTdl) => rule.propertyName === propertyName);
        const isShownItself = isEmbeddedDisplay
            ? !ownRules.some((rule) => rule.boolExpression === "true")
            : widgetTdl["text"]["invisibleInOperation"] !== true;
        const rules: type_ruleTdl[] = widgetTdl["rules"].filter((rule: type_ruleTdl) => isVisible || rule.propertyName !== propertyName);
        if (!isVisible && isEmbeddedDisplay) {
            rules.push(createRule("true", hidden));
        } else if (!isVisible) {
            widgetTdl["text"]["invisibleInOperation"] = true;
        }
        for (const { condition, isShown } of changes) {
            if (!isShown) {
                rules.push(createRule(condition, hidden));
                continue;
            }
            if (isShownItself) rules.push(createRule(condition, shown));
            rules.push(...ownRules.map((rule) => ({ ...rule, id: uuidv4(), boolExpression: `(${condition}) and (${rule.boolExpression})` })));
        }
        widgetTdl["rules"] = rules;
        return true;
    };

    /** Only the widgets inside of it can be seen. */
    private static isContainerWithoutLook = ({ type, style, text, items }: type_widgetTdl) => {
        const isTransparent = (color: unknown) => /,\s*0\)$/.test(`${color}`);
        return type === "Repeater" || (type === "Group" && text["showBox"] === false && items.length === 1
            && style["borderWidth"] === 0 && isTransparent(items[0]["backgroundColor"]));
    };

    /** The rules for the position refer to the display, as the widgets do. They follow when a group moves its widgets. */
    static moveRules = (widgetsTdl: type_widgetTdl[]) => {
        for (const widgetTdl of widgetsTdl) {
            const place = this.placesOfRules.get(widgetTdl);
            if (place === undefined) continue;
            const { left, top } = widgetTdl["style"];
            const offsets: Record<string, number> = { X: left - place.left, Y: top - place.top };
            for (const rule of widgetTdl["rules"]) {
                const offset = offsets[rule.propertyName] ?? 0;
                if (offset !== 0) {
                    rule.propertyValue = Number.isFinite(Number(rule.propertyValue)) ? `${Number(rule.propertyValue) + offset}` : `(${rule.propertyValue}) + ${offset}`;
                }
            }
            this.placesOfRules.set(widgetTdl, { left, top });
        }
    };
}
