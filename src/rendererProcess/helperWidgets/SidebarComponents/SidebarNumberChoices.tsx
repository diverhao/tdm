import * as React from "react";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";

export class SidebarNumberChoices extends SidebarComponent {
    private readonly _obj: Record<string, any>;
    private readonly _propertyName: string;
    private readonly _label: string;
    private readonly _options: Record<string, number>;
    private readonly _extraStyle: Record<string, any>;

    constructor(sidebar: BaseWidgetSidebar, obj: Record<string, any>, propertyName: string, label: string, options: Record<string, number>, extraStyle: Record<string, any> = {}) {
        super(sidebar);
        this._obj = obj;
        this._propertyName = propertyName;
        this._label = label;
        this._options = options;
        this._extraStyle = extraStyle;
    }

    _Element = () => {
        return (
            <form style={this.getFormStyle()}>
                <div>
                    {this.getLabel()}
                </div>
                <select
                    style={{ ...this.getSelectStyle(), ...this.getExtraStyle() }}
                    onChange={(event) => {
                        this.updateWidget(event, parseFloat(event.target.value));
                    }}
                    defaultValue={this.getDefaultValue()}
                >
                    {Object.entries(this.getOptions()).map(([optionName, optionValue]: [string, number], index: number) => {
                        return (
                            <option
                                key={`${index}-${optionValue}`}
                                value={optionValue}
                            >
                                {optionName}
                            </option>
                        )
                    })}
                </select>
            </form>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        if (typeof propertyValue !== "number" || isNaN(propertyValue)) {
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

    getObj = (): Record<string, any> => {
        return this._obj;
    }

    getPropertyName = (): string => {
        return this._propertyName;
    }

    getLabel = (): string => {
        return this._label;
    }

    getOptions = (): Record<string, number> => {
        return this._options;
    }

    getExtraStyle = () => {
        return this._extraStyle;
    }

    getPropertyValue = (): any => {
        return this.getObj()[this.getPropertyName()];
    }

    getDefaultValue = (): number | undefined => {
        const propertyValue = Number(this.getPropertyValue());
        const optionValues = Object.values(this.getOptions());

        if (optionValues.length < 1) {
            return undefined;
        }

        if (isNaN(propertyValue)) {
            return optionValues[0];
        }

        return optionValues.reduce((closestOptionValue: number, optionValue: number) => {
            if (Math.abs(optionValue - propertyValue) < Math.abs(closestOptionValue - propertyValue)) {
                return optionValue;
            }

            return closestOptionValue;
        });
    }

    setPropertyValue = (newValue: number): void => {
        this.getObj()[this.getPropertyName()] = newValue;
    }
}
