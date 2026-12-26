import { type_Group_item_tdl } from "../../../common/types/type_widget_tdl";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { setWidgetsHidden } from "../setWidgetsHidden";
import { v4 as uuidv4 } from "uuid";

/** One tab of a Group widget. */
export class GroupItem {
    private readonly _groupKey: string = `group_widget_group_${uuidv4()}`;
    private _widgetKeys: string[] = [];
    private _name: string = "";
    private _backgroundColor: string = "";

    constructor(item: type_Group_item_tdl) {
        this._name = item["name"];
        this._backgroundColor = item["backgroundColor"];
        this._widgetKeys = [...item["widgetKeys"]];
    }

    getGroupKey = () => {
        return this._groupKey;
    }

    getName = () => {
        return this._name;
    }

    setName = (newName: string) => {
        this._name = newName;
    }

    getBackgroundColor = () => {
        return this._backgroundColor;
    }

    setBackgroundColor = (newColor: string) => {
        this._backgroundColor = newColor;
    }

    getWidgetKeys = () => {
        return this._widgetKeys;
    }

    hideWidgets = (flush: boolean) => {
        setWidgetsHidden(this.getWidgetKeys(), true);
        if (flush === true) {
            g_flushWidgets();
        }
    }

    /** Forget the widgets that were deleted. */
    cleanWidgetKeys = () => {
        this._widgetKeys = this._widgetKeys.filter(widgetKey => g_widgets1.getBaseWidget(widgetKey) !== undefined);
    }

    generateTdl = (): type_Group_item_tdl => {
        return {
            name: this.getName(),
            backgroundColor: this.getBackgroundColor(),
            widgetKeys: this.getWidgetKeys(),
        }
    }
}
