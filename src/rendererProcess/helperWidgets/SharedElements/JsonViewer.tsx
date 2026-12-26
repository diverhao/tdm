import { getBasePath } from "../../global/GlobalVariables";
import * as React from "react"

const style: React.CSSProperties = {
    position: "relative",
    display: "inline-flex",
    flexDirection: "column",
    marginTop: 3,
}

/** React shows nothing for a boolean. A null in the data of a channel arrives in the window as undefined. */
const toText = (value: unknown): string => {
    return String(value ?? null);
}

export const ElementJsonViewer = ({ json, topLevel }: { json: Record<string, any>, topLevel: boolean }) => {
    return (
        <div
            style={{
                position: "relative",
                display: "inline-flex",
                flexDirection: "column",
            }}
        >
            {Object.entries(json).map(([fieldName, value]) => {
                return (
                    <ElementJsonViewerField key={fieldName} fieldName={fieldName} value={value} topLevel={topLevel}></ElementJsonViewerField>
                )
            })}
        </div>
    )
}

const ElementJsonViewerArray = ({ value }: { value: any[] }) => {
    return (
        <div
            style={{
                ...style,
                left: 20,
            }}
        >
            {value.slice(0, 10).map(
                (element, index) => {
                    if (Array.isArray(element)) {
                        return <ElementJsonViewerArray key={index} value={element} />
                    } else if (typeof element === "object" && element !== null) {
                        return <ElementJsonViewerField key={index} fieldName="" value={element} topLevel={false}></ElementJsonViewerField>
                    } else {
                        return <div key={index} style={{ left: 20 }}>{toText(element)}</div>;
                    }
                })}
            {value.length > 10 ? `${value.length - 10} more elements ...` : ""}
        </div>
    )
}

const ElementJsonViewerField = ({ fieldName, value, topLevel }: { fieldName: string, value: any, topLevel: boolean }) => {
    const [expanded, setExpanded] = React.useState(true);

    if (Array.isArray(value)) {
        // only the first 10 elements are shown
        return (
            <div
                style={{ ...style, left: topLevel === true ? 0 : 20, flexDirection: "column" }}
            >
                <div style={{ ...style, left: 0 }}>{fieldName} : [</div>
                <ElementJsonViewerArray value={value} />
                <div style={{ ...style, left: 0 }}>]</div>
            </div>
        )
    } else if (typeof value === "object" && value !== null) {
        return (
            <div
                style={{ ...style, left: topLevel === true ? 0 : 20 }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "flex-start",
                        alignItems: "center",
                        cursor: "pointer",
                    }}
                    onMouseDown={(event) => {
                        if (event.button === 0) {
                            setExpanded(!expanded);
                        }
                    }}
                >
                    {fieldName} {" "}
                    <img src={`${getBasePath()}/webpack/resources/webpages/arrowDown.svg`} height={"8px"}
                        style={{ marginLeft: 5, transform: expanded === true ? "" : `rotate(270deg)` }}
                    ></img>
                </div>
                {expanded === true ?
                    <ElementJsonViewer json={value} topLevel={false} ></ElementJsonViewer>
                    :
                    null
                }
            </div>
        )
    } else {
        return (
            <div
                style={{ ...style, left: topLevel === true ? 0 : 20 }}
            >
                {fieldName} : {toText(value)}
            </div>
        )
    }
}
