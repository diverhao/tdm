import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import { Repeater } from "../../widgets/Repeater/Repeater";
import { ElementRectangleButton } from "../SharedElements/RectangleButton";
import { Macros } from "../../../common/Macros";

/**
 * Represents the rows of a Repeater in the sidebar.
 */
export class SidebarRepeaterRowsConfig extends SidebarComponent {
    _Element = () => {
        return (
            <div style={{
                width: "100%",
            }}>
                <ElementRectangleButton
                    handleMouseDown={() => {
                        const mainWidget = this.getSidebar().getMainWidget();
                        if (mainWidget instanceof Repeater) {
                            const largeInput = this.getSidebar().getSidebarLargeInput();

                            // [Macro1, Macro2] --> "SYS=RNG, SUBSYS=BPM\n SYS=BST, SUBSYS=BLM"
                            const widgetsMacrosStr = mainWidget.getWidgetsMacros().map((widgetMacros) => widgetMacros.getStr()).join("\n");

                            largeInput.createTextareaElement(
                                widgetsMacrosStr,
                                "Macros for each line in Repeater widget",
                                `Each row in below input box represents a row in the Repeater. The macros should be in form of SYS=RNG, SUBSYS=BPM`,
                                (macrosStr: string) => {
                                    if (macrosStr === widgetsMacrosStr) {
                                        return;
                                    }
                                    // A line that was not edited keeps its macros. The text does not tell everything
                                    // about them: a value can have "A,B=3" or spaces at its end.
                                    const oldRows = new Map(mainWidget.getWidgetsMacros().map((macros) => [macros.getStr(), macros]));
                                    // "SYS=RNG, SUBSYS=BPM\n SYS=BST, SUBSYS=BLM" --> [Macros1, Macros2]
                                    const widgetsMacros = macrosStr.split("\n").map((line) => oldRows.get(line) ?? Macros.fromStr(line));
                                    mainWidget.setWidgetsMacros(widgetsMacros);
                                    this.updateWidget(undefined);
                                }
                            )
                        }
                    }}
                >
                    Configure
                </ElementRectangleButton>
            </div>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined) => {
        event?.preventDefault();

        commitSidebarEdit(this.getWidgetKey());
    };
}
