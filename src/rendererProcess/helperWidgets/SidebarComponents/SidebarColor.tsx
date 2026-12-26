import * as React from "react";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import { Collapsible } from "../ColorPicker/Collapsible";
import { rgbaArrayToRgbaStr } from "../../../common/GlobalMethods";

export class SidebarColor extends SidebarComponent {
    private readonly _obj: Record<string, any>;
    private readonly _propertyName: string;
    private readonly _label: string;

    constructor(sidebar: BaseWidgetSidebar, obj: Record<string, any>, propertyName: string, label: string) {
        super(sidebar);
        this._obj = obj;
        this._propertyName = propertyName;
        this._label = label;
    }

    _Element = () => {
        return (
            <Collapsible
                rgbColorStr={this.getPropertyValue()}
                updateFromSidebar={(event: React.SyntheticEvent | null | undefined, _propertyName: string, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
                    this.updateWidget(event, propertyValue);
                }}
                title={this.getLabel()}
                eventName={"border-color"}
            />
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValueNumArray: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        if (!Array.isArray(propertyValueNumArray)) {
            return;
        }

        if (propertyValueNumArray.length !== 4) {
            return;
        }

        if (typeof propertyValueNumArray[0] !== "number" || typeof propertyValueNumArray[1] !== "number" || typeof propertyValueNumArray[2] !== "number" || typeof propertyValueNumArray[3] !== "number") {
            return;
        }

        const propertyValue = rgbaArrayToRgbaStr(propertyValueNumArray as number[]);

        const orig = this.getPropertyValue();

        if (propertyValue === orig) {
            return;
        } else {
            this.setPropertyValue(propertyValue);
        }

        commitSidebarEdit(this.getWidgetKey(), false);
    };

    getObj = () => {
        return this._obj;
    }

    getPropertyName = () => {
        return this._propertyName;
    }

    getLabel = () => {
        return this._label;
    }

    getPropertyValue = () => {
        return this.getObj()[this.getPropertyName()];
    }

    setPropertyValue = (newValue: string) => {
        this.getObj()[this.getPropertyName()] = newValue;
    }
}
