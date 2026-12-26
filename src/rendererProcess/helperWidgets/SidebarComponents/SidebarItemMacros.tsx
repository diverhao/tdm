import * as React from "react";
import { type_macros_tdl } from "../../../common/types/type_widget_tdl";
import { ElementMacrosTable } from "../SharedElements/MacrosTable";
import { sidebarFormStyle } from "../SharedElements/SidebarBlocks";

/** The macros of an item in a list of the sidebar, for example of an embedded display. */
export const SidebarItemMacros = ({ macros }: { macros: type_macros_tdl }) => {
    return (
        <>
            <div style={{ ...sidebarFormStyle, position: "relative", width: "100%" }}>
                <div>Macros</div>
            </div>
            <div>
                <ElementMacrosTable headlineName1={"Name"} headlineName2={"Value"} macrosData={macros}></ElementMacrosTable>
            </div>
        </>
    );
};
