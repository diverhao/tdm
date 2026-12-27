import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { ElementRectangleButton, ElementRectangleButtonDefaultBackgroundColor } from "../../helperWidgets/SharedElements/RectangleButton";
import { DataViewer } from "../DataViewer/DataViewer";

// What the CA Snooper and the Casw windows have in common: the inputs, the buttons for the views and the plot.

/** A label with a text input. The text is only used after the Enter key. */
export const drawInputLine = ({ label, value, setValue, applyValue, note }: {
    label: string,
    value: string,
    setValue: (newValue: string) => void,
    applyValue: () => void,
    note?: string,
}): React.JSX.Element => {
    return (
        <div style={{
            display: "inline-flex",
            flexDirection: "row",
            width: "100%",
            paddingBottom: 5,
        }}>
            <div style={{
                display: "inline-flex",
                width: defaultFontSize * 10,
            }}>
                {label}
            </div>
            <form onSubmit={(event) => {
                event.preventDefault();
                applyValue();
            }}>
                <input
                    value={value}
                    onChange={(event) => {
                        event.preventDefault();
                        setValue(event.target.value);
                    }}
                    style={{
                        borderRadius: 0,
                        border: "solid 1px rgba(80, 80, 80, 1)",
                        outline: "none",
                    }}
                >
                </input>
            </form>
            {note === undefined ? null : <div style={{ color: "rgba(100, 100, 100, 1)" }}>{note}</div>}
        </div>
    );
};

/** One button for each view, the button of the selected view has the normal color. */
export const drawViewButtons = <T extends string>(views: [T, string][], selectedView: T, selectView: (view: T) => void): React.JSX.Element => {
    return (
        <div style={{
            display: "inline-flex",
            flexDirection: "row",
            marginTop: 10,
            marginBottom: 10,
        }}
        >
            {views.map(([view, title], index) => (
                <ElementRectangleButton
                    key={view}
                    defaultBackgroundColor={selectedView === view ? ElementRectangleButtonDefaultBackgroundColor : "grey"}
                    marginLeft={index === 0 ? 0 : 10}
                    handleMouseDown={() => {
                        selectView(view);
                    }}
                >
                    {title}
                </ElementRectangleButton>
            ))}
        </div>
    );
};

/** The plot is a DataViewer widget of the same window. It is moved in here by movePlotIntoTool(). */
export const drawPlotArea = (isShown: boolean): React.JSX.Element => {
    return (
        <div
            id="DataViewerWrapper"
            style={{
                position: "relative",
                width: "100%",
                height: "100%",
                display: isShown ? "inline-flex" : "none",
            }}
        >
        </div>
    );
};

/** In an ordinary display every DataViewer is a widget of its own, a tool beside it must leave it alone. */
export const isToolWindow = (): boolean => g_widgets1.getRoot().getDisplayWindowClient().getIsUtilityWindow();

/** Returns false if there is no plot for the tool, or if the plot or its area is not in the page yet. */
export const movePlotIntoTool = (): boolean => {
    if (!isToolWindow()) {
        return false;
    }
    const ElementDataViewer = document.getElementById("DataViewer");
    const ElementDataViewerWrapper = document.getElementById("DataViewerWrapper");
    if (ElementDataViewer === null || ElementDataViewerWrapper === null) {
        return false;
    }
    ElementDataViewerWrapper.appendChild(ElementDataViewer);
    return true;
};

/**
 * Give the plot the size of the table. When the table is hidden, measure the area of the
 * plot, which takes the same place in the window.
 */
export const resizePlot = (table: HTMLElement | null | undefined): void => {
    if (!isToolWindow()) {
        return;
    }
    let width = table?.offsetWidth ?? 0;
    let height = table?.offsetHeight ?? 0;

    const ElementDataViewer = document.getElementById("DataViewer");
    const ElementDataViewerWrapper = document.getElementById("DataViewerWrapper");
    if (width === 0 && ElementDataViewer !== null && ElementDataViewerWrapper !== null) {
        // a plot that is larger than the new window gives the page scroll bars, measure without it
        const display = ElementDataViewer.style.display;
        ElementDataViewer.style.display = "none";
        width = ElementDataViewerWrapper.offsetWidth;
        height = ElementDataViewerWrapper.offsetHeight;
        ElementDataViewer.style.display = display;
        if (width !== 0) {
            // the borders of the table
            width = width + 2;
        }
    }

    if (width === 0 || height === 0) {
        return;
    }
    for (const widget of g_widgets1.getWidgets2().values()) {
        if (widget instanceof DataViewer) {
            widget.getStyle()["width"] = width;
            widget.getStyle()["height"] = height;
            widget.updatePlot(false);
            g_widgets1.addToForceUpdateWidgets(widget.getWidgetKey());
        }
    }
    g_flushWidgets();
};
