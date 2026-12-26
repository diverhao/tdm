import * as React from "react";
import { ARTICLE, P } from "../Elements"

export const Dummy = (linkPath: string) => {
    return <Element linkPath={linkPath}></Element>
}

const Element = ({ linkPath }: { linkPath: string }) => {
    const registry = React.useRef<Record<string, string[]>>({});
    return (
        <ARTICLE registry={registry} linkPath={linkPath} title={"Work In Progress"}>
            <P>
                Please allow us more time to finish this documentation.
            </P>
        </ARTICLE>
    )

};

