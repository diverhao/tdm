import * as React from "react";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";

export class SidebarStringChoices extends SidebarComponent {
    private readonly _obj: Record<string, any>;
    private readonly _propertyName: string;
    private readonly _label: string;
    private readonly _options: Record<string, string> | Record<string, Record<string, string>>;
    private readonly _extraStyle: Record<string, any>;
    private readonly _onChange: ((newValue: string) => void) | undefined;

    /**
     * @param onChange called after another choice was made, for a property that depends on this one. The change of both is
     * one undo step.
     */
    constructor(sidebar: BaseWidgetSidebar, obj: Record<string, any>, propertyName: string, label: string, options: Record<string, string> | Record<string, Record<string, string>>, extraStyle: Record<string, any> = {}, onChange?: (newValue: string) => void) {
        super(sidebar);
        this._obj = obj;
        this._propertyName = propertyName;
        this._label = label;
        this._options = options;
        this._extraStyle = extraStyle;
        this._onChange = onChange;
    }

    _Element = () => {
        const isGrouped = typeof Object.values(this.getOptions())[0] === "object";

        return (
            <form style={this.getFormStyle()}>
                <div>
                    {this.getLabel()}
                </div>
                <select
                    style={{ ...this.getSelectStyle(), ...this.getExtraStyle() }}
                    onChange={(event) => {
                        this.updateWidget(event, event.target.value);
                    }}
                    defaultValue={this.getPropertyValue()}
                >
                    {isGrouped ?
                        Object.entries(this.getOptions()).map(([groupName, groupMembers]: [string, Record<string, string>], index: number) => {
                            return (
                                <optgroup label={groupName} key={`${groupName}-${index}`}>
                                    {this.renderOptions(groupMembers)}
                                </optgroup>
                            )
                        })
                        :
                        this.renderOptions(this.getOptions() as Record<string, string>)
                    }
                </select>
            </form>
        );
    };

    private renderOptions = (options: Record<string, string>) => {
        return Object.entries(options).map(([optionName, optionValue]: [string, string], index: number) => {
            return (
                <option
                    key={`${index}-${optionValue}`}
                    value={optionValue}
                >
                    {optionName}
                </option>
            )
        });
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        if (typeof propertyValue !== "string") {
            return;
        }

        const orig = this.getPropertyValue();

        if (propertyValue === orig) {
            return;
        } else {
            this.setPropertyValue(propertyValue);
            this._onChange?.(propertyValue);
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

    getOptions = () => {
        return this._options;
    }

    getPropertyValue = () => {
        return this.getObj()[this.getPropertyName()];
    }

    getExtraStyle = () => {
        return this._extraStyle;
    }

    setPropertyValue = (newValue: string) => {
        this.getObj()[this.getPropertyName()] = newValue;
    }
}
