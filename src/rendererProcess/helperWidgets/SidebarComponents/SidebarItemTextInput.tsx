import * as React from "react";
import type { SidebarComponent } from "./SidebarComponent";

type type_props = {
    /** the list that contains the item */
    items: SidebarComponent;
    title: string;
    /** Title of the large input box, which opens with a click on the title. Without it there is no large input box. */
    readableText?: string;
    name: string;
    /** the text as it is typed */
    value: string;
    setValue: (newValue: string) => void;
    getStoredValue: () => string;
    updateValue: (event: React.SyntheticEvent | undefined, newValue: string) => void;
};

/**
 * A text of an item in a list of the sidebar, for example the label of an action. The enter key stores the text,
 * leaving the field without it shows the stored one again.
 */
export const SidebarItemTextInput = ({ items, title, readableText, name, value, setValue, getStoredValue, updateValue }: type_props) => {
    return (
        <div
            style={{
                display: "inline-flex",
                flexDirection: "row",
                width: "100%",
                justifyContent: "space-between",
                alignItems: "center",
            }}
        >
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => updateValue(event, value)}
                style={{ ...items.getFormStyle(), width: "100%" }}
            >
                {readableText === undefined ?
                    <div>{title}</div>
                    :
                    <items._ElementInputLabel
                        value={value}
                        setValue={setValue}
                        readableText={readableText}
                        updater={(newValue: string) => updateValue(undefined, newValue)}
                    >
                        {title}
                    </items._ElementInputLabel>
                }
                <input
                    style={items.getInputStyle()}
                    type="string"
                    name={name}
                    value={value}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setValue(event.target.value)}
                    onBlur={() => setValue(getStoredValue())}
                />
            </form>
        </div>
    );
};
