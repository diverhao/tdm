import * as React from "react";
import { getBasePath } from "../../global/GlobalVariables";
import { ElementButton } from "../SharedElements/MacrosTable";

type type_handler = (event: React.MouseEvent<HTMLDivElement>) => void;

/** The buttons of an item in a list of the sidebar: move it up, move it down and delete it. */
export const SidebarItemButtons = ({ onMoveUp, onMoveDown, onRemove }: { onMoveUp: type_handler; onMoveDown: type_handler; onRemove: type_handler }) => {
    return (
        <>
            <ElementButton onClick={onMoveUp}>
                &#8593;{" "}
            </ElementButton>
            <ElementButton onClick={onMoveDown}>
                &#8595;{" "}
            </ElementButton>
            <ElementButton onClick={onRemove}>
                <img
                    src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                    style={{
                        width: "50%",
                        height: "50%",
                    }}
                ></img>
            </ElementButton>
        </>
    );
};
