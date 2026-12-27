import * as React from "react";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { parseNumberField } from "../SharedElements/parseNumberField";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";

export class SidebarNumberInput extends SidebarComponent {
    private readonly _obj: Record<string, any>;
    private readonly _propertyName: string;
    private readonly _label: string;
    private readonly _isUpdatedFromWidget: boolean;
    private readonly _extraStyle: Record<string, any>;
    private readonly _minimum: number;
    private readonly _isInteger: boolean;

    constructor(sidebar: BaseWidgetSidebar, obj: Record<string, any>, propertyName: string, label: string, isUpdatedFromWidget: boolean = false, extraStyle: Record<string, any> = {}, minimum: number = -Infinity, isInteger: boolean = false) {
        super(sidebar);
        this._obj = obj;
        this._propertyName = propertyName;
        this._label = label;
        this._isUpdatedFromWidget = isUpdatedFromWidget;
        this._extraStyle = extraStyle;
        this._minimum = minimum;
        this._isInteger = isInteger;
    }

    _Element = () => {
        const [numStr, setNumStr] = React.useState<string>(`${this.getPropertyValue()}`);

        if (this.isUpdatedFromWidget()) {
            this._updateFromWidget = (propertyValue: number) => {
                setNumStr(`${propertyValue}`);
            };
        }

        return (
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    // always, otherwise the browser submits the form and reloads the window
                    event.preventDefault();
                    const num = parseNumberField(numStr);
                    if (num >= this._minimum && (!this._isInteger || Number.isInteger(num))) {
                        this.updateWidget(event, num);
                    }
                    setNumStr(`${this.getPropertyValue()}`);
                }}
                style={this.getFormStyle()}
            >
                <div>
                    {this.getLabel()}
                </div>
                <input
                    style={{ ...this.getInputStyle(), width: "65.6%", ...this.getExtraStyle() }}
                    type="string"
                    name="text"
                    value={numStr}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        const newVal = event.target.value;
                        setNumStr(newVal);
                    }}
                    // must use enter to change the value
                    onBlur={() => {
                        const orig = this.getPropertyValue();
                        if (`${orig}` !== numStr) {
                            setNumStr(`${orig}`);
                        }
                    }}
                />
            </form>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        if (typeof propertyValue !== "number") {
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

    isUpdatedFromWidget = () => {
        return this._isUpdatedFromWidget;
    }

    getExtraStyle = () => {
        return this._extraStyle;
    }

    setPropertyValue = (newValue: number) => {
        this.getObj()[this.getPropertyName()] = newValue;
    }
}
