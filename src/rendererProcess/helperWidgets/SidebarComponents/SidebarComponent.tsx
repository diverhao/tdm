import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import * as React from "react";
import { SidebarBlockBody, SidebarBlockTitle, SidebarHorizontalLine } from "../SharedElements/SidebarBlocks";

/**
 * One setting, or a group of settings, of a widget in its sidebar. It draws the setting, writes a change from the sidebar
 * to the widget, and shows a change that was made in the widget.
 */
export abstract class SidebarComponent {
    _sidebar: BaseWidgetSidebar;

    constructor(sidebar: BaseWidgetSidebar) {
        this._sidebar = sidebar;
    }

    // when the widget is changed, e.g. by mouse move, the sidebar values should be updated
    // assigned inside _Element
    _updateFromWidget: (propertyValue: any) => void = () => { };
    getUpdateFromWidget = () => {
        return this._updateFromWidget;
    };

    // update widget's appearance from sidebar
    abstract updateWidget: (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => void;

    // --------------------------- JSX ---------------------

    abstract _Element: () => React.JSX.Element;

    _BlockTitle = SidebarBlockTitle;
    _BlockBody = SidebarBlockBody;
    _HorizontalLine = SidebarHorizontalLine;

    _ElementInputLabel = ({ value, setValue, children, readableText, updater }: any) => {
        return (
            <div
                onClick={() => {
                    this.getSidebar().getSidebarLargeInput().createElement(value, setValue, readableText, updater);
                }}
            >
                {children}
            </div>
        )
    }

    getElement = () => {
        return <this._Element></this._Element>;
    };

    // --------------------- getters ---------------------

    getSidebar = () => {
        return this._sidebar;
    };

    getMainWidget = () => {
        return this.getSidebar().getMainWidget();
    };

    getStyle = () => {
        return this.getMainWidget().getStyle();
    };

    getText = () => {
        return this.getMainWidget().getText();
    };

    getFormStyle = () => {
        return this.getSidebar().getFormStyle();
    };

    getInputStyle = () => {
        return this.getSidebar().getInputStyle();
    };

    getSelectStyle = () => {
        return this.getSidebar().getSelectStyle();
    };

    getWidgetKey = () => {
        return this.getMainWidget().getWidgetKey();
    };
}
