import * as React from "react";
import { followMouse } from "../../global/followMouse";
import { g_widgets1 } from "../../global/GlobalVariables";

/**
 * Let the left mouse button drag a control of the sidebar, such as a slider or a field of the color picker. One drag is
 * one undo step.
 *
 * @param moveTo show and apply the value at this position in the window
 *
 * @returns the function for a press on the control
 */
export const useSliderDrag = (moveTo: (clientX: number, clientY: number) => void): (event: React.MouseEvent) => void => {
    const finish = React.useRef(() => { });

    // the control can go away in the middle of a drag, for example with the Esc key or with the display
    React.useEffect(() => () => finish.current(), []);

    return (event: React.MouseEvent) => {
        if (event.button !== 0) {
            return;
        }
        const root = g_widgets1.getRoot();
        const register = () => {
            finish.current = () => { };
            // not in the history of another display
            if (g_widgets1.getRoot() === root) {
                root.getDisplayWindowClient().getActionHistory().registerAction();
            }
        };
        moveTo(event.clientX, event.clientY);
        const stop = followMouse(event, ({ clientX, clientY }) => moveTo(clientX, clientY), register);
        finish.current = () => {
            stop();
            register();
        };
    };
};
