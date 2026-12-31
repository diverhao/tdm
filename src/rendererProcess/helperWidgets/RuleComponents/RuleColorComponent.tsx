import * as React from "react";
import { BaseWidgetRule } from "../../widgets/BaseWidget/BaseWidgetRule";
import { RuleComponent } from "./RuleComponent";
import { Collapsible } from "../ColorPicker/Collapsible";
import * as GlobalMethods from "../../../common/GlobalMethods";

export class RuleColorComponent extends RuleComponent {
    private _obj: Record<string, any>;
    private _objName: string;
    private _propertyName: string;
    // the index in the item colors, if the widget keeps the color there
    private _itemIndex: number | undefined;

    constructor(rule: BaseWidgetRule, objName: "text" | "style", propertyName: string, itemIndex?: number) {
        super(rule);
        this._itemIndex = itemIndex;
        this._propertyName = propertyName;
        this._objName = objName;
        const mainWidget = this.getRule().getRules().getMainWidget();
        this._obj = objName === "style" ? mainWidget.getStyle() : mainWidget.getText();
    }

    ElementPropertyValue = () => {
        const [, forceUpdate] = React.useState({});

        return (
            <Collapsible
                rgbColorStr={this.getRuleTdl()["propertyValue"]}
                updateFromSidebar={(event: React.SyntheticEvent | null | undefined, _propertyName: string, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
                    event?.preventDefault();

                    const ruleTdl = this.getRuleTdl();
                    const newVal = GlobalMethods.rgbaArrayToRgbaStr(propertyValue as number[]);
                    if (newVal === ruleTdl["propertyValue"]) {
                        return;
                    }
                    // not rule.setPropertyValue(): the color picker stores the undo step when the color is chosen
                    ruleTdl["propertyValue"] = newVal;
                    forceUpdate({});
                }}
                title={"is"}
                eventName={"background-color"}
            />
        );
    };

    /**
     * The input string is the color, in any CSS notation.
     */
    evaluatePropertyValue = (input: string): Record<string, any> => {
        const propertyName = this.getPropertyName();
        const objName = this.getObjName();
        const result: Record<string, any> = {};
        const result1: Record<string, any> = {};
        result1[propertyName] = input;
        result[objName] = result1;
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
        if (this._itemIndex !== undefined) {
            // a widget can have less than two items
            return this.getRule().getRules().getMainWidget().getItemColors()[this._itemIndex] ?? this.getObj()["fallbackColor"];
        }
        return this.getObj()[this.getPropertyName()];
    };
}
