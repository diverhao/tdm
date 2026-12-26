import { BaseWidgetRules } from "./BaseWidgetRules";
import * as React from "react";
import { ElementButton } from "../../helperWidgets/SharedElements/MacrosTable";
import { RuleComponent } from "../../helperWidgets/RuleComponents/RuleComponent";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { defaultFontSize, defaultFontFamily } from "../../../common/GlobalVariables";
import { BaseWidget } from "./BaseWidget";
import { SidebarBlockBody } from "../../helperWidgets/SharedElements/SidebarBlocks";
import { Log } from "../../../common/Log";
import { appendPvValue, evaluatePvExpression, parsePvExpression, type type_pv_expression } from "./PvExpression";
import { ruleComponentCreators } from "./ruleComponentCreators";

export type type_rule_tdl = {
    boolExpression: string;
    propertyName: string;
    // ! always string, it may contain PV name, must be converted to the corresponding value: number, boolean or others
    propertyValue: string | undefined;
    id: string;
};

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
    private _propertyValue: type_pv_expression = { pvNames: [], parts: [] };
    // the PV names in these expressions after the expansion of macros
    private _expandedChannelNamesInBoolExpression: string[] = [];
    private _expandedChannelNamesInPropertyValue: string[] = [];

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

    /**
     * Evaluate bool expression <br>
     *
     * @returns {boolean} A finite number other than 0 counts as true. Anything else that is not true or false counts as false.
     */
    evaluateBoolExpression = (): boolean => {
        const expression = this._boolExpression;
        // a widget is drawn for the first time before its rules are active
        if (g_widgets1.isEditing() || expression === undefined) {
            return false;
        }
        const channelsManager = g_widgets1.getChannelsManager();
        let hasAllValues = true;
        let problem: unknown;
        try {
            const result = evaluatePvExpression(expression.parts, this._expandedChannelNamesInBoolExpression, (channelName) => {
                const value = channelsManager.getWidgetValue(channelName, true);
                hasAllValues = hasAllValues && value !== undefined;
                return value;
            });
            if (typeof result === "boolean" || Number.isFinite(result)) {
                return Boolean(result);
            }
            problem = `the result is ${result}`;
        } catch (e) {
            problem = e;
        }
        // it is normal that a comparison fails as long as a PV is not connected
        if (hasAllValues) {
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
        try {
            const channelsManager = g_widgets1.getChannelsManager();
            let propertyValue = "";
            // the same as an expression to calculate, where a negative PV value needs parentheses
            let expression = "";
            for (const part of this._propertyValue.parts) {
                const value = typeof part === "string"
                    ? part
                    : channelsManager.getWidgetValue(this._expandedChannelNamesInPropertyValue[part], true);
                if (value === undefined) {
                    return undefined;
                }
                propertyValue += `${value}`;
                expression = appendPvValue(expression, value);
            }
            // the result's type must be correct for this property
            // e.g. the "left" property must be a number
            return this.getRuleComponent()?.evaluatePropertyValue(propertyValue, expression);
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
