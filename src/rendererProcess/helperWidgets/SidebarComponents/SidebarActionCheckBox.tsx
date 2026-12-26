import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";

/** A property of an action that is true or false. */
export const SidebarActionCheckBox = ({ widgetKey, title, getStoredValue, storeValue }: {
    widgetKey: string;
    title: string;
    getStoredValue: () => boolean;
    storeValue: (newValue: boolean) => void;
}) => {
    const [checked, setChecked] = React.useState(getStoredValue());

    return (
        <form
            style={{
                display: "inline-flex",
                justifyContent: "space-between",
                alignItems: "center",
            }}
        >
            <div>{title}</div>
            <input
                type="checkbox"
                checked={checked}
                onChange={() => {
                    if (getStoredValue() === !checked) {
                        return;
                    }
                    storeValue(!checked);
                    commitSidebarEdit(widgetKey);
                    setChecked(!checked);
                }}
            />
        </form>
    );
};
