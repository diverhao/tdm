import { BaseWidgetRules } from "./BaseWidgetRules";
import * as React from "react";
import { ElementButton } from "../../helperWidgets/SharedElements/MacrosTable";
import { RuleComponent } from "../../helperWidgets/RuleComponents/RuleComponent";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { defaultFontSize, defaultFontFamily } from "../../../common/GlobalVariables";
import { BaseWidget } from "./BaseWidget";
import { SidebarBlockBody } from "../../helperWidgets/SharedElements/SidebarBlocks";
import { Log } from "../../../common/Log";
import { isNumericText } from "../../../common/Epics";
import { asksForMissingValue, evaluatePvExpression, findQuotedPvs, parsePvExpression, toBoolean, type type_pv_expression } from "./PvExpression";
import { ruleComponentCreators } from "./ruleComponentCreators";

export type type_rule_tdl = {
    boolExpression: string;
    propertyName: string;
    // ! always string, it may contain PV name, must be converted to the corresponding value: number, boolean or others
    propertyValue: string | undefined;
    id: string;
};

/** Rules with these names set a text */
const textProperties = ["Text", "Off Text", "On Text", "Label", "Fallback Text", "Default File Name"];

export abstract class BaseWidgetRule {
    _rules: BaseWidgetRules;
    _index: number;
    _ruleComponent: RuleComponent | undefined;
    /**
     * Types of rules that this widget can have, the subclass fills it in with addRuleComponentTypes()
     */
    _ruleComponentTypes: string[] = [];
    _ruleComponentTypesMap: Record<string, string> = {};

    // the expressions with the PV names as written in the tdl. The bool expression is undefined until the display operates.
    private _boolExpression: type_pv_expression | undefined = undefined;
    // the bool expression asks whether a PV is missing, as in "[val0] == undefined"
    private _asksForMissingPv: boolean = false;
    private _propertyValue: type_pv_expression = { pvNames: [], parts: [] };
    // the PV names in these expressions after the expansion of macros
    private _expandedChannelNamesInBoolExpression: string[] = [];
    private _expandedChannelNamesInPropertyValue: string[] = [];
    // The PVs in these expressions of which a display from a .bob file takes the name of the state, as "pvStr0" does in
    // Phoebus. In a TDL the value of an enum PV is always a number.
    private _statePvsInBoolExpression: Set<number> = new Set();
    private _statePvsInPropertyValue: Set<number> = new Set();
    // In a display from a .bob file the property value itself says which tab it is if a PV has no value. Any other rule
    // does nothing then.
    private _canMissValues: boolean = false;

    // the bool expression that has been reported in the log
    private _reportedBoolExpression: string | undefined = undefined;

    _formStyle: Record<string, any> = {
        display: "inline-flex",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: 2,
        marginBottom: 2,
    };

    _inputStyle: Record<string, any> = {
        width: "65%",
        fontFamily: defaultFontFamily,
        fontSize: defaultFontSize,
    };

    constructor(index: number, baseWidgetRules: BaseWidgetRules) {
        this._rules = baseWidgetRules;
        this._index = index;
    }

    // ------------------------- rule component -------------------------

    /**
     * Invoked when the rule type is changed on the sidebar, i.e. when we select a new type,
     * or adding a new rule. The tdl property name should have been updated. <br>
     *
     * (1) create a new rule component according to the tdl, replace the old rule component <br>
     *
     * (2) update property value in ruleTdl, the caller registers this change in the history <br>
     *
     * @param {boolean} useWidgetValue - If true, it gets the widget's current value and use it in rule;
     * if false, it will get the value from rule tdl.
     */
    renewRuleComponent = (useWidgetValue: boolean = false) => {
        // human readable name: e.g. "Background Color"
        const ruleType = this.getPropertyName();

        if (!this.getRuleComponentTypes().includes(ruleType)) {
            return;
        }
        // convert human-readable type name to internal type name
        const createRuleComponent = ruleComponentCreators[this.mapRuleComponentType(ruleType)];
        if (createRuleComponent === undefined) {
            Log.error("Error! No creation function for", ruleType);
            return;
        }
        const newRuleComponent = createRuleComponent(this);
        // when we create a new rule, use widget's current value
        if (useWidgetValue) {
            const widgetValue = newRuleComponent.getWidgetValue();
            // a rule stores text, also for numbers and booleans
            this.getRuleTdl()["propertyValue"] = widgetValue === undefined ? undefined : `${widgetValue}`;
        }
        this.setRuleComponent(newRuleComponent);
    };

    mapRuleComponentType = (ruleSpecificType: string) => {
        return this.getRuleComponentTypesMap()[ruleSpecificType];
    };

    addRuleComponentTypes = (newRuleComponentTypes: string[]) => {
        this.getRuleComponentTypes().push(...newRuleComponentTypes);
    };

    /**
     * Do not offer these types for a new rule, because the widget does not use them. A saved rule keeps its type.
     */
    removeRuleComponentTypes = (unusedTypes: string[]) => {
        const savedType = this.getPropertyName();
        this._ruleComponentTypes = this._ruleComponentTypes.filter((name) => name === savedType || !unusedTypes.includes(name));
    };

    // -------------------------- expressions --------------------------

    /**
     * Parse bool expression to internal data structures. <br>
     *
     * Invoked when the display window is set to operating mode.
     *
     */
    parseBoolExpression = () => {
        const boolExpression = this.getBoolExpression();
        if (boolExpression === undefined) {
            return;
        }
        this._boolExpression = parsePvExpression(boolExpression);
        this._expandedChannelNamesInBoolExpression = this.expandChannelNames(this._boolExpression.pvNames);
        this._statePvsInBoolExpression = this.isFromPhoebus() ? findQuotedPvs(this._boolExpression.parts) : new Set();
        this._asksForMissingPv = asksForMissingValue(this._boolExpression.parts);
    };

    /**
     * Expand the bool expression. Extract and expand the PV names. <br>
     *
     * Invoked when the display is changed to operation.
     */
    parsePropertyValue = () => {
        const propertyValue = this.getPropertyValue();
        if (propertyValue === undefined) {
            return;
        }
        this._propertyValue = parsePvExpression(`${propertyValue}`);
        this._expandedChannelNamesInPropertyValue = this.expandChannelNames(this._propertyValue.pvNames);
        const isFromPhoebus = this.isFromPhoebus();
        const isText = textProperties.includes(this.getPropertyName());
        // the index of a tab, or a number, can depend on a comparison of texts
        this._statePvsInPropertyValue = !isFromPhoebus ? new Set() : isText ? new Set(this._propertyValue.pvNames.keys()) : findQuotedPvs(this._propertyValue.parts);
        this._canMissValues = isFromPhoebus && this.getPropertyName() === "Select Tab Index";
    };

    resetStuff = () => {
        this._boolExpression = undefined;
        this._expandedChannelNamesInBoolExpression = [];

        this._propertyValue = { pvNames: [], parts: [] };
        this._expandedChannelNamesInPropertyValue = [];
    };

    getRawChannelNames = () => {
        // .SEVR is converted to its original channel name in main process
        return [...this._boolExpression?.pvNames ?? [], ...this._propertyValue.pvNames];
    };

    private isFromPhoebus = (): boolean => this.getRules().getMainWidget().getAllMacros().isFromPhoebus();

    private expandChannelNames = (rawChannelNames: string[]): string[] => {
        const macros = this.getRules().getMainWidget().getAllMacros();
        return rawChannelNames.map((rawChannelName) => BaseWidget.expandChannelName(rawChannelName, macros));
    };

    // -------------------- value in operating mode --------------------

    getValue = (): Record<string, any> | undefined => {
        if (g_widgets1.isEditing()) {
            return undefined;
        }
        if (this.evaluateBoolExpression()) {
            return this.evaluatePropertyValue();
        } else {
            return undefined;
        }
    };

    /** The present values of these PVs, undefined for a PV that is missing. A number in brackets is a constant. */
    private getPvValues = (pvNames: string[], statePvs: Set<number>) => {
        const channelsManager = g_widgets1.getChannelsManager();
        return pvNames.map((pvName, index) => {
            if (isNumericText(pvName)) return pvName;
            // an empty structure is no value
            if (channelsManager.isWithoutSample(pvName)) return undefined;
            return statePvs.has(index) ? channelsManager.getStateText(pvName) : channelsManager.getWidgetValue(pvName, true);
        });
    };

    /**
     * Evaluate bool expression <br>
     *
     * As long as one of its PVs is missing, i.e. it is not connected or has no value yet, the result is false. Only an
     * expression that asks for this, such as "[val0] == undefined", is calculated also without the PV.
     *
     * @returns {boolean} A finite number other than 0 counts as true. Anything else that is not true or false counts as false.
     */
    evaluateBoolExpression = (): boolean => {
        const expression = this._boolExpression;
        // a widget is drawn for the first time before its rules are active
        if (g_widgets1.isEditing() || expression === undefined) {
            return false;
        }
        let isPvMissing = false;
        let problem: unknown;
        try {
            const pvNames = this._expandedChannelNamesInBoolExpression;
            const values = this.getPvValues(pvNames, this._statePvsInBoolExpression);
            isPvMissing = values.includes(undefined);
            if (isPvMissing && !this._asksForMissingPv) {
                return false;
            }
            const result = evaluatePvExpression(expression.parts, pvNames, (_, index) => values[index]);
            const isTrue = toBoolean(result);
            if (isTrue !== undefined) {
                return isTrue;
            }
            problem = `the result is ${result}`;
        } catch (e) {
            problem = e;
        }
        // it is normal that a comparison fails without a PV
        if (!isPvMissing) {
            this.reportBoolExpression(problem);
        }
        return false;
    };

    /**
     * Tell the author of the display why this rule does nothing, once for each expression.
     */
    private reportBoolExpression = (problem: unknown) => {
        const boolExpression = this.getBoolExpression();
        if (this._reportedBoolExpression === boolExpression) {
            return;
        }
        this._reportedBoolExpression = boolExpression;
        const widgetKey = this.getRules().getMainWidget().getWidgetKey();
        Log.warn(`Rule ${this.getIndex() + 1} of ${widgetKey} counts as false, "${boolExpression}" is not true or false:`, `${problem}`);
    };

    /**
     * Evaluate the property value expression
     *
     * If the returned result is "undefined", this rule's value will be ignored. Depending on the rule's type,
     * it may return a style or text for the widget.
     */
    evaluatePropertyValue = (): { style?: Record<string, any>; text?: Record<string, any> } | undefined => {
        if (g_widgets1.isEditing()) {
            return undefined;
        }
        const { parts } = this._propertyValue;
        // there is no property value, or its brackets are not balanced
        if (parts.length === 0) {
            return undefined;
        }
        try {
            const pvNames = this._expandedChannelNamesInPropertyValue;
            const values = this.getPvValues(pvNames, this._statePvsInPropertyValue);
            if (values.includes(undefined) && !this._canMissValues) {
                return undefined;
            }
            const propertyValue = parts.map((part) => `${typeof part === "string" ? part : values[part]}`).join("");
            // the result's type must be correct for this property
            // e.g. the "left" property must be a number
            return this.getRuleComponent()?.evaluatePropertyValue(propertyValue, () => evaluatePvExpression(parts, pvNames, (_, index) => values[index]));
        } catch (e) {
            return undefined;
        }
    };

    // ---------------------------- elements ----------------------------

    _Element = () => {
        const [, forceUpdate] = React.useState({});
        return (
            <this._BlockBody>
                <div style={{ position: "relative", display: "inline-flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div
                        style={{
                            fontWeight: "bold",
                        }}
                    >{`# ${this.getIndex() + 1}`}</div>
                    <div style={{ display: "inline-flex", alignItems: "center" }}>
                        <this.ElementRemoveRule></this.ElementRemoveRule>
                        <this.ElementMoveUpRule></this.ElementMoveUpRule>
                        <this.ElementMoveDownRule></this.ElementMoveDownRule>
                    </div>
                </div>

                {this.getRuleComponent()?.getElementBoolExpression()}
                <this.ElementSelectComponent forceUpdate={forceUpdate}></this.ElementSelectComponent>
                {this.getRuleComponent()?.getElementPropertyValue()}
            </this._BlockBody>
        );
    };

    ElementRemoveRule = () => {
        return (
            <ElementButton
                onClick={() => {
                    this.getRules().removeRule(this.getIndex());
                }}
            >
                <img
                    src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                    style={{
                        width: "50%",
                        height: "50%",
                    }}
                ></img>
            </ElementButton>
        );
    };

    ElementMoveUpRule = () => {
        return (
            <ElementButton
                onClick={() => {
                    this.getRules().moveUpRule(this.getIndex());
                }}
            >
                &#8593;
            </ElementButton>
        );
    };

    ElementMoveDownRule = () => {
        return (
            <ElementButton
                onClick={() => {
                    this.getRules().moveDownRule(this.getIndex());
                }}
            >
                &#8595;
            </ElementButton>
        );
    };

    ElementSelectComponent = ({ forceUpdate }: any) => {
        return (
            <form style={{ ...this.getFormStyle() }}>
                <div>property</div>

                <select
                    style={{ ...this.getInputStyle(), paddingTop: 1, paddingBottom: 1, width: "69%" }}
                    onChange={(event) => {
                        event.preventDefault();
                        this.setPropertyName(event.target.value);
                        this.renewRuleComponent(true);
                        this.getRules().registerAction();
                        forceUpdate({});
                    }}
                    value={this.getRuleTdl()["propertyName"]}
                >
                    {this.getRuleComponentTypes().map((name: string, index: number) => {
                        return <option key={`${name}-${index}`}>{name}</option>;
                    })}
                </select>
            </form>
        );
    };

    _BlockBody = SidebarBlockBody;

    getElement = (): React.JSX.Element => {
        return <this._Element key={`${this.getPropertyName()}-${this.getIndex()}`}></this._Element>;
    };

    // ---------------------------- rule tdl ----------------------------

    getRuleTdl = (): type_rule_tdl => {
        const rulesTdl = this.getRules().getRulesTdl();
        return rulesTdl[this._index];
    };

    getBoolExpression = (): string => {
        return this.getRuleTdl()["boolExpression"];
    };

    setBoolExpression = (newExpression: string) => {
        this.getRuleTdl()["boolExpression"] = newExpression;
    };

    getPropertyValue = () => {
        return this.getRuleTdl()["propertyValue"];
    };
    /**
     * Update property value in rule tdl, and register the change in the history
     */
    setPropertyValue = (propertyValue: string | undefined) => {
        if (propertyValue === this.getPropertyValue()) {
            return;
        }
        this.getRuleTdl()["propertyValue"] = propertyValue;
        this.getRules().registerAction();
    };

    getPropertyName = () => {
        return this.getRuleTdl()["propertyName"];
    };

    setPropertyName = (newType: string) => {
        this.getRuleTdl()["propertyName"] = newType;
    };

    // ---------------------- getters and setters ----------------------

    getRules = () => {
        return this._rules;
    };

    getIndex = () => {
        return this._index;
    };

    setIndex = (newIndex: number) => {
        this._index = newIndex;
    };

    getRuleComponent = () => {
        return this._ruleComponent;
    };
    setRuleComponent = (newRuleComponent: RuleComponent) => {
        this._ruleComponent = newRuleComponent;
    };

    getRuleComponentTypes = () => {
        return this._ruleComponentTypes;
    };

    getRuleComponentTypesMap = () => {
        return this._ruleComponentTypesMap;
    };

    getFormStyle = () => {
        return this._formStyle;
    };

    getInputStyle = () => {
        return this._inputStyle;
    };
}
