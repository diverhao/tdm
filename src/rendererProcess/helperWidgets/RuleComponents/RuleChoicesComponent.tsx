import * as React from "react";
import { BaseWidgetRule } from "../../widgets/BaseWidget/BaseWidgetRule";
import { RuleComponent } from "./RuleComponent";
import { Log } from "../../../common/Log";
import { sidebarFormStyle, sidebarInputStyle } from "../SharedElements/SidebarBlocks";

export class RuleChoicesComponent extends RuleComponent {
    private _obj: Record<string, any>;
    private _objName: string;
    private _propertyValueType: "string" | "number";
    private _propertyName: string;
    private _choices: Record<string, string>;

    constructor(rule: BaseWidgetRule, objName: "text" | "style", propertyName: string, propertyValueType: "string" | "number", choices: Record<string, string>) {
        super(rule);
        this._propertyName = propertyName;
        this._propertyValueType = propertyValueType;
        this._objName = objName;
        this._choices = choices;
        const mainWidget = this.getRule().getRules().getMainWidget();
        this._obj = objName === "style" ? mainWidget.getStyle() : mainWidget.getText();
    }

    ElementPropertyValue = () => {
        return (
            <form style={sidebarFormStyle}>
                <div>
                    is:
                </div>
                <select
                    style={sidebarInputStyle}
                    onChange={(event) => {
                        event?.preventDefault();

                        const propertyValue = event.target.value; // always a string
                        // it also stores the undo step, no need to flush widget
                        this.getRule().setPropertyValue(propertyValue);
                    }}
                    defaultValue={this.getRule().getPropertyValue()}
                >
                    {Object.entries(this.getChoices()).map(([choiceName, choiceValue]: [string, number | string], index: number) => {
                        return (
                            <option
                                key={`${index}-${choiceValue}`}
                                value={choiceValue}
                            >
                                {choiceName}
                            </option>
                        )
                    })}
                </select>
            </form>

        )
    };

    /**
     * Convert the input string to the type of the property, either a "number" or a "string", then
     * generate a style or text object with this property. The object is empty if the input does not fit.
     */
    evaluatePropertyValue = (input: string): Record<string, any> => {
        const propertyName = this.getPropertyName();
        const objName = this.getObjName();
        const propertyValueType = this.getPropertyValueType();
        const result: Record<string, any> = {};
        result[objName] = {};
        try {
            // no need to evaluate
            let propertyValue: string | number = input;
            if (propertyValueType === "number") {
                const propertyValueNum = parseFloat(propertyValue);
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

    getChoices = () => {
        return this._choices;
    }

    /**
     * used in BaseWidgetRules.renewRuleComponent() to initialize the rule TDL
     * value by retrieving the current static value, e.g. style["left"]
     */
    getWidgetValue = () => {
        return this.getObj()[this.getPropertyName()];
    };
}
