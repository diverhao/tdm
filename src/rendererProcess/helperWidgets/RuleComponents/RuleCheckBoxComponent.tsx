import * as React from "react";
import { BaseWidgetRule } from "../../widgets/BaseWidget/BaseWidgetRule";
import { RuleComponent } from "./RuleComponent";
import { toBoolean } from "../../widgets/BaseWidget/PvExpression";
import { lazyMathjs } from "../../lazy/lazyLibraries";
import { Log } from "../../../common/Log";

export class RuleCheckBoxComponent extends RuleComponent {
    private _obj: Record<string, any>;
    private _objName: string;
    private _propertyName: string;
    private readonly _choices: { checked: string, unchecked: string } | undefined;
    private readonly _missingValue: boolean | undefined;

    /**
     * @param choices what the property is when the box is checked or not, for a property that is not true or false
     * @param missingValue what the property is in a file that does not have it
     */
    constructor(rule: BaseWidgetRule, objName: "text" | "style", propertyName: string, choices?: { checked: string, unchecked: string }, missingValue?: boolean) {
        super(rule);
        this._propertyName = propertyName;
        this._choices = choices;
        this._missingValue = missingValue;
        this._objName = objName;
        const mainWidget = this.getRule().getRules().getMainWidget();
        this._obj = objName === "style" ? mainWidget.getStyle() : mainWidget.getText();
    }

    ElementPropertyValue = () => {
        const [, forceUpdate] = React.useState({});

        let booleanValue = false;
        try {
            const propertyValue = this.getRule().getPropertyValue();
            if (propertyValue !== undefined) {
                booleanValue = toBoolean(lazyMathjs().evaluate(propertyValue)) ?? false;
            }
        } catch (e) {
            // not an expression, the box is not checked
        }

        return (
            <form style={this.getRule().getFormStyle()}>
                <div>is</div>
                <input
                    type="checkbox"
                    checked={booleanValue}
                    onChange={() => {
                        // it also stores the undo step, no need to flush widget
                        this.getRule().setPropertyValue(`${!booleanValue}`);
                        forceUpdate({});
                    }}
                />
            </form>
        );
    };

    /**
     * Evaluate the expression, normally "true" or "false", then generate a style or text object
     * with this property. The object is empty if the expression cannot be evaluated or is not true or false.
     */
    evaluatePropertyValue = (_input: string, calculate: () => unknown): Record<string, any> => {
        const propertyName = this.getPropertyName();
        const objName = this.getObjName();
        const result: Record<string, any> = {};
        result[objName] = {};
        try {
            const propertyValue = toBoolean(calculate());
            if (propertyValue === undefined) {
                return result;
            }
            const result1: Record<string, any> = {};
            result1[propertyName] = this._choices === undefined ? propertyValue
                : propertyValue ? this._choices.checked : this._choices.unchecked;
            result[objName] = result1;
        } catch (e) {
            Log.error(e);
        }
        return result;
    };

    // --------------------- getters ------------------------

    getObj = () => {
        return this._obj;
    }

    getObjName = () => {
        return this._objName;
    }

    getPropertyName = () => {
        return this._propertyName;
    }

    /**
     * used in BaseWidgetRules.renewRuleComponent() to initialize the rule TDL
     * value by retrieving the current static value, e.g. style["left"]
     */
    getWidgetValue = () => {
        const value = this.getObj()[this.getPropertyName()] ?? this._missingValue;
        return this._choices === undefined ? value : value === this._choices.checked;
    };
}
