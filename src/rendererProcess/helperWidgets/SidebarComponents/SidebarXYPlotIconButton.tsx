import * as React from "react";
import { getBasePath } from "../../global/GlobalVariables";

/** A small picture in the title line of an axis or a trace in the sidebar of the XY Plot. It works as a button. */
export const SidebarXYPlotIconButton = ({ picture, marginRight, onClick }: { picture: string; marginRight?: number; onClick: () => void }) => {
    const elementRef = React.useRef<HTMLDivElement>(null);
    return (
        <div
            style={{
                opacity: 0.25,
                marginRight: marginRight,
            }}
            ref={elementRef}
            onMouseEnter={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["cursor"] = "pointer";
                    elementRef.current.style["opacity"] = "1";
                }
            }}
            onMouseLeave={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["cursor"] = "default";
                    elementRef.current.style["opacity"] = "0.25";
                }
            }}
            onClick={onClick}
        >
            <img src={`${getBasePath()}/webpack/resources/webpages/${picture}`} width="12px"></img>
        </div>
    );
};
