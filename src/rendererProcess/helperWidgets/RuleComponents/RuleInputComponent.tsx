import * as React from "react";
import { BaseWidgetRule } from "../../widgets/BaseWidget/BaseWidgetRule";
import { RuleComponent } from "./RuleComponent";
import { lazyMathjs } from "../../lazy/lazyLibraries";
import { Log } from "../../../common/Log";

export class RuleInputComponent extends RuleComponent {
    private _obj: Record<string, any>;
    private _objName: string;
    private _propertyValueType: "string" | "number";
    private _propertyName: string;

    constructor(rule: BaseWidgetRule, objName: "text" | "style", propertyName: string, propertyValueType: "string" | "number") {
        super(rule);
        this._propertyName = propertyName;
        this._propertyValueType = propertyValueType;
        this._objName = objName;
        const mainWidget = this.getRule().getRules().getMainWidget();
        this._obj = objName === "style" ? mainWidget.getStyle() : mainWidget.getText();
    }

    ElementPropertyValue = () => {
        const [propertyValue, setPropertyValue] = React.useState<string>(`${this.getRule().getPropertyValue()}`);

        return (
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    // write whatever to the rule TDL
                    event?.preventDefault();

                    if (propertyValue !== `${this.getRule().getPropertyValue()}`) {
                        // it also stores the undo step, no need to flush widget
                        this.getRule().setPropertyValue(propertyValue);
                    }
                }}
                style={this.getRule().getFormStyle()}
            >
                <div>value is</div>
                <input
                    style={this.getRule().getInputStyle()}
                    type="text"
                    name="left"
                    value={propertyValue}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        setPropertyValue(event.target.value);
                    }}
                    onBlur={() => {
                        setPropertyValue(`${this.getRule().getPropertyValue()}`);
                    }}
                />
            </form>
        );
    };

    /**
     * Evaluate the input string to the type of the property, either a "number" or a "string", then
     * generate a style or text object with this property. The object is empty if the input does not fit.
     */
    evaluatePropertyValue = (input: string, expression: string): Record<string, any> => {
        const propertyName = this.getPropertyName();
        const objName = this.getObjName();
        const propertyValueType = this.getPropertyValueType();
        const result: Record<string, any> = {};
        result[objName] = {};
        try {
            let propertyValue: string | number = input;
            if (propertyValueType === "number") {
                const propertyValueNum = this.evaluateNumber(input, expression);
                if (isNaN(propertyValueNum)) {
                    return result;
                }
                propertyValue = propertyValueNum;
            }
            const result1: Record<string, any> = {};
            result1[propertyName] = propertyValue;
            result[objName] = result1;
        } catch (e) {
            Log.error(e);
        }
        return result;
    };

    /**
     * The number in the text, which may also be an expression, e.g. "200 + (-3) * 8". The PV values are already filled in.
     *
     * Returns NaN if the text is not numeric.
     */
    private evaluateNumber = (input: string, expression: string): number => {
        // Number("") is 0
        if (input.trim() === "") {
            return NaN;
        }
        // most rules have a plain number, which does not need the expression parser
        const num = Number(input);
        if (Number.isFinite(num)) {
            return num;
        }
        try {
            const result = lazyMathjs().evaluate(expression);
            if (typeof result === "number") {
                // a PV that is NaN or Infinity cannot place or size a widget
                return Number.isFinite(result) ? result : NaN;
            }
        } catch (e) {
            // not an expression
        }
        // a number with a unit, such as "12px"
        return parseFloat(input);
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

    getPropertyValueType = () => {
        return this._propertyValueType;
    }

    /**
     * used in BaseWidgetRules.renewRuleComponent() to initialize the rule TDL
     * value by retrieving the current static value, e.g. style["left"]
     */
    getWidgetValue = () => {
        return this.getObj()[this.getPropertyName()];
    };
}
