import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import { Repeater } from "../../widgets/Repeater/Repeater";
import { ElementRectangleButton } from "../SharedElements/RectangleButton";
import { Macros } from "../../../common/Macros";

// Textareas display both CRLF and CR as LF. Compare that text but keep the original macros of unedited rows.
const rowText = (row: Macros) => row.getStr().replace(/\r\n?/g, "\n");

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
                            const widgetsMacrosStr = mainWidget.getWidgetsMacros().map(rowText).join("\n");

                            largeInput.createTextareaElement(
                                widgetsMacrosStr,
                                "Macros for each line in Repeater widget",
                                `Each row in below input box represents a row in the Repeater. The macros should be in form of SYS=RNG, SUBSYS=BPM`,
                                (macrosStr: string) => {
                                    if (macrosStr === widgetsMacrosStr) {
                                        return;
                                    }
                                    mainWidget.setWidgetsMacros(this.readRows(macrosStr, mainWidget.getWidgetsMacros()));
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

    /**
     * "SYS=RNG, SUBSYS=BPM\nSYS=BST, SUBSYS=BLM" --> [Macros1, Macros2]
     *
     * A row that was not edited keeps its macros. The text does not tell everything about them: a value can have "A,B=3",
     * spaces at its end or a line break, and two different rows can look the same. So the old rows are taken in their
     * order, first the ones behind all edited lines.
     */
    private readRows = (text: string, oldRows: Macros[]): Macros[] => {
        const oldTexts = oldRows.map(rowText);
        // what is not read yet, with a line break before and behind each row
        let rest = `\n${text}\n`;
        let end = oldRows.length;
        while (end > 0 && rest.endsWith(`\n${oldTexts[end - 1]}\n`)) {
            end--;
            rest = rest.slice(0, -oldTexts[end].length - 1);
        }

        const isSameLength = text.split("\n").length === oldTexts.join("\n").split("\n").length;
        const rows: Macros[] = [];
        let next = 0;
        while (rest !== "\n") {
            const isHere = (oldText: string) => rest.startsWith(`\n${oldText}\n`);
            const nextPlace = oldTexts.findIndex((oldText, place) => place >= next && isHere(oldText));
            // a line can also be a copy of one before it, or have been moved
            const place = nextPlace === -1 ? oldTexts.findIndex(isHere) : nextPlace;
            const rowText = oldTexts[place] ?? rest.slice(1, rest.indexOf("\n", 1));
            rows.push(oldRows[place] ?? Macros.fromStr(rowText));
            rest = rest.slice(rowText.length + 1);
            if (place !== -1) {
                next = place + 1;
            } else if (isSameLength) {
                // an edited line, not a new one
                next++;
            }
        }
        return [...rows, ...oldRows.slice(end)];
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined) => {
        event?.preventDefault();

        commitSidebarEdit(this.getWidgetKey());
    };
}
