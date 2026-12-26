import * as React from "react";
import { g_widgets1, calcSidebarWidth } from "../../global/GlobalVariables";
import { Log } from "../../../common/Log";
import type { BaseWidgetSidebar } from "./BaseWidgetSidebar";

/**
 * What the sidebars of all widgets have in common, called at the beginning of their _Element(). <br>
 *
 * It defines sidebar.updateFromWidget(), with which the widget shows its new position and size in the sidebar while
 * it is moved or resized, and it keeps the width of the sidebar correct.
 *
 * @param otherUpdates the properties that only this type of widget has, and how the sidebar shows their new values
 */
export const useSidebarUpdates = (
    sidebar: BaseWidgetSidebar,
    otherUpdates: Record<string, (propertyValue: unknown) => void> = {},
) => {
    // when we move the widget out of vertical range, the sidebar width is not calculated correctly due to the asynchronous
    // calculation of window size,
    // check the window vertical scrollbar width one more time to have a correct sidebar width
    const [sidebarWidthUpdater, setSidebarWidthUpdater] = React.useState<number>(calcSidebarWidth());
    React.useEffect(() => {
        if (sidebarWidthUpdater !== calcSidebarWidth()) {
            setSidebarWidthUpdater(calcSidebarWidth());
            g_widgets1.updateSidebar(true);
        }
    });

    sidebar.updateFromWidget = React.useCallback<BaseWidgetSidebar["updateFromWidget"]>((_event, propertyName, propertyValue) => {
        switch (propertyName) {
            case "left":
                sidebar.getSidebarX().getUpdateFromWidget()(propertyValue as number);
                break;
            case "top":
                sidebar.getSidebarY().getUpdateFromWidget()(propertyValue as number);
                break;
            case "width":
                sidebar.getSidebarWidth().getUpdateFromWidget()(propertyValue as number);
                break;
            case "height":
                sidebar.getSidebarHeight().getUpdateFromWidget()(propertyValue as number);
                break;
            default:
                if (propertyName in otherUpdates) {
                    otherUpdates[propertyName](propertyValue);
                } else {
                    Log.error("Unknown property from sidebar: ", propertyName);
                }
        }
    }, []);
};
