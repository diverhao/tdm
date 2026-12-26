import * as React from "react";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";

export class SidebarCheckBox extends SidebarComponent {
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
        const [, forceUpdate] = React.useState({});

        return (
            <div
                style={this.getFormStyle()}
            >
                <div>{this.getLabel()}</div>
                <input
                    type="checkbox"
                    checked={this.getPropertyValue()}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        this.updateWidget(event, !this.getPropertyValue());
                        forceUpdate({});
                    }}
                />
            </div>
        );
    };

    updateWidget = (_event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        // do not preventDefault()

        if (typeof propertyValue !== "boolean") {
            return;
        }

        const orig = this.getPropertyValue();

        if (propertyValue === orig) {
            return;
        } else {
            this.setPropertyValue(propertyValue);
        }

        commitSidebarEdit(this.getWidgetKey());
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

    setPropertyValue = (newValue: boolean) => {
        this.getObj()[this.getPropertyName()] = newValue;
    }
}
