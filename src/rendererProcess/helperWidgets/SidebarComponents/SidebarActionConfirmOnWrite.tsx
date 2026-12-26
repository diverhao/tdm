import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import type { SidebarActionItems } from "./SidebarActionItems";
import type { type_action_writepv_tdl } from "../../../common/types/type_widget_tdl";

type type_confirmation = Pick<type_action_writepv_tdl, "confirmOnWrite" | "confirmOnWriteUsePassword" | "confirmOnWritePassword">;

/**
 * Whether the user must confirm an action before it is done, and with which password.
 *
 * @param getTdl returns the action. It is read each time, the action can be moved in the list.
 */
export const SidebarActionConfirmOnWrite = ({ items, title, getTdl }: { items: SidebarActionItems; title: string; getTdl: () => type_confirmation }) => {
    const [confirmOnWrite, setConfirmOnWrite] = React.useState<boolean>(getTdl()["confirmOnWrite"]);
    const [confirmOnWriteUsePassword, setConfirmOnWriteUsePassword] = React.useState<boolean>(getTdl()["confirmOnWriteUsePassword"]);
    const [confirmOnWritePassword, setConfirmOnWritePassword] = React.useState<string>(getTdl()["confirmOnWritePassword"]);

    const update = <K extends keyof type_confirmation>(propertyName: K, newValue: type_confirmation[K]) => {
        const tdl = getTdl();
        if (tdl[propertyName] === newValue) {
            return;
        }
        tdl[propertyName] = newValue;
        commitSidebarEdit(items.getWidgetKey());
    };

    return (
        <div
            style={{
                display: "inline-flex",
                flexDirection: "column",
                position: "relative",
            }}
        >
            <form style={{ ...items.getFormStyle(), transition: "all .1s ease-in" }}>
                <div>{title}</div>
                <input
                    type="checkbox"
                    checked={confirmOnWrite}
                    onChange={() => {
                        update("confirmOnWrite", !confirmOnWrite);
                        setConfirmOnWrite(!confirmOnWrite);
                    }}
                />
            </form>

            <form
                style={{
                    ...items.getFormStyle(),
                    transition: "all .1s ease-in",
                    display: confirmOnWrite === true ? "inline-flex" : "none",
                }}
            >
                <div>Use password:</div>
                <input
                    type="checkbox"
                    checked={confirmOnWriteUsePassword}
                    onChange={() => {
                        update("confirmOnWriteUsePassword", !confirmOnWriteUsePassword);
                        setConfirmOnWriteUsePassword(!confirmOnWriteUsePassword);
                    }}
                />
            </form>

            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    update("confirmOnWritePassword", confirmOnWritePassword);
                }}
                style={{
                    ...items.getFormStyle(),
                    display: confirmOnWrite === true && confirmOnWriteUsePassword === true ? "inline-flex" : "none",
                }}
            >
                <div>Pasword:</div>
                <input
                    style={items.getInputStyle()}
                    type="text"
                    name="password"
                    value={confirmOnWritePassword}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setConfirmOnWritePassword(event.target.value)}
                    // must use enter to change the value
                    onBlur={() => setConfirmOnWritePassword(getTdl()["confirmOnWritePassword"])}
                />
            </form>
        </div>
    );
};
