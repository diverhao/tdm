import { hasRoomForTwoLines } from "../../../common/hasRoomForTwoLines";
import type { BaseWidget } from "./BaseWidget";
import { isPhoebusWidget } from "./phoebusState";

/**
 * Whether the text of a widget continues on the next line if it is too long.
 *
 * Phoebus only shows the lines that fit into the height of the widget, TDM shows all of them. So in a widget from a .bob
 * file with space for one line the text stays in this line, otherwise its end would be below the widget.
 */
export const isTextWrapped = (widget: BaseWidget): boolean => {
    const { height, fontSize } = widget.getAllStyle();
    return widget.getAllText()["wrapWord"] === true && (!isPhoebusWidget(widget) || hasRoomForTwoLines({ height, fontSize }));
};
