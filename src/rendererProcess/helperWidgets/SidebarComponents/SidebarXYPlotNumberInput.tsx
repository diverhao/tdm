import * as React from "react";
import { parseNumberField } from "../SharedElements/parseNumberField";
import { sidebarFormStyle } from "../SharedElements/SidebarBlocks";

type type_props = {
    name: "valMin" | "valMax" | "numGrids" | "lineWidth" | "pointSize";
    children: React.ReactNode;
    getValue: () => number;
    updateValue: (newValue: number) => void;
};

const parseInput = (name: type_props["name"], text: string): number | undefined => {
    const number = parseNumberField(text);
    const value = name === "numGrids" ? Math.trunc(number) : number;
    if (isNaN(value) || (name === "numGrids" && value < 0)) {
        return undefined;
    }
    return value;
};

/**
 * A number of an axis or a trace in the sidebar of the XY Plot. The Enter key sets the new value. A text that is
 * not a number is replaced by the present value: NaN cannot be saved in a display file.
 */
export const SidebarXYPlotNumberInput = ({ name, children, getValue, updateValue }: type_props) => {
    const [text, setText] = React.useState(`${getValue()}`);
    return (
        <form
            spellCheck={false}
            onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const newValue = parseInput(name, text);
                if (newValue === undefined) {
                    setText(`${getValue()}`);
                } else {
                    updateValue(newValue);
                }
            }}
            style={{ ...sidebarFormStyle, width: "100%" }}
        >
            <div>{children}</div>
            <input
                style={{ width: "55%" }}
                type="text"
                name={name}
                value={text}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => setText(event.target.value)}
                // must use enter to change the value
                onBlur={() => setText(`${getValue()}`)}
            />
        </form>
    );
};
