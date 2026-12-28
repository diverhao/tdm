import * as React from "react";
import { ARTICLE, P } from "../Elements"

export const Macro = (linkPath: string) => {
    return <Element linkPath={linkPath}></Element>
}

const Element = ({ linkPath }: { linkPath: string }) => {
    const registry = React.useRef<Record<string, string[]>>({});

    return (<ARTICLE registry={registry} linkPath={linkPath} title={"Macro"}>
        <P>
            Definition of macro. 
            Macro format.
            Places that macros are used: command line (for all windows, except those that an ActionButton opens without the parent macros),
            profile (only for default windows), Canvas, ActionButton.
            Macro inheritance: external &ge; Canvas. The external comes from command line, profile, Action button.
            In a display from a .bob file its own macros come first, as in Phoebus: Canvas &ge; external
        </P>
    </ARTICLE>)
};
