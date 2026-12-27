import { v4 as uuidv4 } from "uuid";
import { stripIaDeclaration } from "../../common/Epics";
import { Log } from "../../common/Log";
import { BobExpressionParser } from "./BobExpressionParser";
import { bobRuleNames } from "./bobRuleNames";
import { addTerms, andTerms, chooseTerm, compareTerms, constantTerm, isKnownTerm, multiplyTerms, orTerms, truthOf, type_pvUse, type_term } from "./bobTerms";
import { convertBobPvName } from "./convertBobPvName";

type type_bobJson = Record<string, any>;
type type_widgetTdl = Record<string, any>;
type type_ruleTdl = { boolExpression: string; propertyName: string; propertyValue: string; id: string };

/** The value of a property if a condition is true: an XML element, or an expression that calculates it */
type type_case = { condition: type_term; value: unknown; calculated?: type_term };
type type_rule = { name: string; property: string; pvNames: string[]; cases: type_case[]; isKnown: type_term[] };

/** What a case changes in the TDL: numbers, texts and booleans, or the expression of a number */
type type_changes = Record<string, string | number | boolean>;

/** Whether a widget is shown, and the condition for the opposite */
type type_visibility = { isVisible: boolean; opposite?: string };

const invisibleSetting = "text.invisibleInOperation";

/** Values that show whether a property has any effect in TDM */
const samples = [{ color: [{ "$": { red: "1", green: "2", blue: "3" } }] }, "true", "false", "1", "2", "9"];

/** An EmbeddedDisplay cannot be made invisible, but a rule can move it to where nobody sees it. */
const farAway = "-100000";

/** Properties that are true or false */
const booleanProperties = new Set([
    "visible", "transparent", "border_alarm_sensitive", "wrap_words", "show_units", "show_value", "show_scale", "show_led",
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
 * In TDM each expression is a rule of its own, all rules that are true are applied, and the last one wins.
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
        const rules = this.readRules(bobWidgetJson);
        const rulesTdl: type_ruleTdl[] = [...widgetTdl["rules"]];
        for (const rule of rules) {
            if (isEmbeddedDisplay && ["file", "visible"].includes(rule.property)) {
                continue;
            }
            try {
                rulesTdl.push(...this.convertRule(rule, bobWidgetJson, widgetTdl, convertWidget));
            } catch (e) {
                this.report(rule.name, bobWidgetJson, e);
            }
        }
        widgetTdl["rules"] = rulesTdl;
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
        convertWidget: (bobWidgetJson: type_bobJson) => type_widgetTdl,
    ): type_ruleTdl[] => {
        if (rule.property === "enabled") {
            // nothing changes in the TDL of a text entry that such a rule can only enable
            throw new Error(`TDM has no rule for "${rule.property}"`);
        }
        const settings = this.getSettings(widgetTdl);
        const convertProperty = (value: unknown) => this.getChanges(settings, convertWidget({ ...bobWidgetJson, [rule.property]: [value], rules: undefined }));
        const cases = rule.cases.map((ruleCase) => ({ condition: ruleCase.condition, changes: this.getChangesOfCase(ruleCase, bobWidgetJson[rule.property]?.[0], convertProperty) }));

        const names = [...new Set(cases.flatMap(({ changes }) => Object.keys(changes)))];
        if (names.length === 0 && samples.every((value) => Object.keys(convertProperty(value)).length === 0)) {
            throw new Error(`TDM does not have the property "${rule.property}"`);
        }
        const ruleNames = bobRuleNames[widgetTdl["type"]] ?? {};
        if (names.length > 0 && names.every((name) => ruleNames[name] === undefined)) {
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
            for (const [index, { condition }] of [...cases.entries()].reverse()) {
                // the value in the file is only needed instead of the value of a rule before this one
                if (values[index] !== present || rulesOfSetting.length > 0) {
                    rulesOfSetting.push(...this.createRules(condition, ruleNames[name], this.convertValue(name, values[index]), rule));
                }
            }
            result.push(...rulesOfSetting);
        }
        return result;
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

    // ------------------------- reading a rule -------------------------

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
        const conditions: string[] = (ruleJson["exp"] ?? []).map((expJson: type_bobJson) => expJson["$"]?.["bool_exp"] ?? "");
        const readCases = (expJson: type_bobJson, index: number): type_case[] => {
            const condition = truthOf(parse(conditions[index]));
            const value = expJson["value"]?.[0] ?? "";
            if (`${isCalculated}`.toLowerCase() !== "true") return [{ condition, value }];
            const calculated = parse(this.textOf(expJson["expression"]?.[0] ?? value));
            if (calculated.type === "integer" && booleanProperties.has(property)) {
                // Phoebus takes 1 and 0 for true and false, and ignores any other number
                const isEqualTo = (number: number) => andTerms(condition, compareTerms(calculated, "==", constantTerm(number)));
                return [{ condition: isEqualTo(1), value: "true" }, { condition: isEqualTo(0), value: "false" }, { condition, value: bobWidgetJson[property]?.[0] }];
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
        const hasLabel = (expression: string) => (expression.match(/"[^"]*"|'[^']*'/g) ?? []).some((text) => Number.isNaN(Number(text.slice(1, -1))));
        const getUse = (pv: number): type_pvUse => {
            if (conditions.some((condition) => contains(condition, `pvStr${pv}`) && hasLabel(condition))) return "label";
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

    private static getChangesOfCase = ({ value, calculated }: type_case, valueInFile: unknown, convertProperty: (value: unknown) => type_changes): type_changes => {
        if (calculated === undefined || calculated.type === "text") {
            if (value === undefined) throw new Error("its text cannot be calculated");
            return convertProperty(value);
        }
        // Two numbers tell how the setting follows from the property, for example the position with the offset of a line.
        // The number in the file would change nothing.
        const [first, second] = [1001, 3003, 5005].filter((number) => number !== parseFloat(this.textOf(valueInFile)));
        const [firstChanges, secondChanges] = [convertProperty(`${first}`), convertProperty(`${second}`)];
        return Object.fromEntries(Object.entries(firstChanges).map(([name, firstValue]) => {
            const secondValue = secondChanges[name];
            if (firstValue === `${first}` && calculated.pv !== undefined) return [name, calculated.text];
            if (typeof firstValue !== "number" || typeof secondValue !== "number") throw new Error(`"${name}" cannot be calculated`);
            const factor = (secondValue - firstValue) / (second - first);
            const offset = firstValue - factor * first;
            const product = factor === 1 ? calculated : multiplyTerms(constantTerm(factor), calculated);
            return [name, (offset === 0 ? product : addTerms(product, "+", constantTerm(offset))).text];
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
        let isOpposite = constantTerm(false);
        for (const rule of rules) {
            try {
                if (rule.cases.some(({ calculated }) => calculated !== undefined)) throw new Error("the name of the file is calculated");
                if (rule.cases.some(({ condition }) => condition.constant === true)) {
                    // this rule always applies, so the ones before it never do
                    tabIndex = constantTerm(0);
                    isOpposite = constantTerm(false);
                }
                for (const { condition: isTrue, value } of [...rule.cases].reverse()) {
                    const condition = this.whenKnown(isTrue, rule);
                    const index = getTabIndex(convertWidget({ ...bobWidgetJson, file: [value], rules: undefined }));
                    isOpposite = chooseTerm(condition, constantTerm((index !== undefined) !== isVisible), isOpposite);
                    if (index !== undefined) tabIndex = chooseTerm(condition, constantTerm(index), tabIndex);
                }
            } catch (e) {
                this.report(rule.name, bobWidgetJson, e);
            }
        }
        if (displays.length > 0) widgetTdl["displays"] = displays;
        if (displays.length > 1) {
            widgetTdl["text"]["showTab"] = false;
            widgetTdl["rules"].push({ boolExpression: "true", propertyName: "Select Tab Index", propertyValue: tabIndex.text, id: uuidv4() });
        }
        this.hideWith({ isVisible, opposite: isOpposite.constant === false ? undefined : isOpposite.text }, widgetTdl);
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

    static hasVisibilityRule = (bobWidgetJson: type_bobJson): boolean => {
        return (bobWidgetJson["rules"]?.[0]?.["rule"] ?? []).some((ruleJson: type_bobJson) => ruleJson["$"]?.["prop_id"] === "visible");
    };

    private static getVisibility = (bobWidgetJson: type_bobJson, rules: type_rule[]): type_visibility => {
        // everything else, for example a macro, is true, the default of this property
        const isTrue = (element: unknown) => !["false", "no", "0"].includes(this.textOf(element).toLowerCase());
        const isVisible = isTrue(bobWidgetJson["visible"]?.[0]);
        const isOpposite = rules
            .filter(({ property }) => property === "visible")
            .map((rule) => this.whenKnown(rule.cases.reduceRight((otherwise, { condition, value }) => (
                chooseTerm(condition, constantTerm(isTrue(value) !== isVisible), otherwise)
            ), constantTerm(false)), rule))
            .reduce(orTerms, constantTerm(false));
        return { isVisible, opposite: isOpposite.constant === false ? undefined : isOpposite.text };
    };

    /**
     * Hide a widget together with the widget around it.
     *
     * @returns false if a rule cannot hide this type of widget
     */
    private static hideWith = ({ isVisible, opposite }: type_visibility, widgetTdl: type_widgetTdl): boolean => {
        if (isVisible && opposite === undefined) return true;

        const isEmbeddedDisplay = widgetTdl["type"] === "EmbeddedDisplay";
        const propertyName = isEmbeddedDisplay ? "X" : bobRuleNames[widgetTdl["type"]]?.[invisibleSetting];
        const [hidden, shown] = isEmbeddedDisplay ? [farAway, `${widgetTdl["style"]["left"]}`] : ["true", "false"];
        const createRule = (boolExpression: string, propertyValue: string): type_ruleTdl => ({ boolExpression, propertyName, propertyValue, id: uuidv4() });
        if (propertyName === undefined) {
            if (!isVisible) widgetTdl["text"]["invisibleInOperation"] = true;
            return opposite === undefined || this.isContainerWithoutLook(widgetTdl);
        }
        const rules: type_ruleTdl[] = widgetTdl["rules"];
        if (isVisible) {
            rules.push(createRule(opposite as string, hidden));
            return true;
        }

        const isShown = isEmbeddedDisplay
            ? !rules.some((rule) => rule.propertyName === propertyName && rule.boolExpression === "true")
            : widgetTdl["text"]["invisibleInOperation"] !== true;
        const ownRules = rules.filter((rule) => rule.propertyName === propertyName);
        const otherRules = rules.filter((rule) => rule.propertyName !== propertyName);
        if (isEmbeddedDisplay) {
            otherRules.push(createRule("true", hidden));
        } else {
            widgetTdl["text"]["invisibleInOperation"] = true;
        }
        if (opposite !== undefined) {
            if (isShown) otherRules.push(createRule(opposite, shown));
            otherRules.push(...ownRules.map((rule) => ({ ...rule, boolExpression: `(${opposite}) and (${rule.boolExpression})` })));
        }
        widgetTdl["rules"] = otherRules;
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
