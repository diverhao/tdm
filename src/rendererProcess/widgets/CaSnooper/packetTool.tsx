import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { EpicsDate } from "../../../common/EpicsDate";
import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { g_widgets1, lastSecondCountChannelName } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { ElementRectangleButton, ElementRectangleButtonDefaultBackgroundColor } from "../../helperWidgets/SharedElements/RectangleButton";
import { DataViewer } from "../DataViewer/DataViewer";

/** Accept whole numbers with optional thousands separators, as in the displayed maximum of 100,000. */
export const parsePacketSetting = (text: string): number | undefined => {
    const value = text.trim();
    if (!/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(value)) {
        return undefined;
    }
    const number = Number(value.replaceAll(",", ""));
    return Number.isSafeInteger(number) ? number : undefined;
};

export const savePacketData = (tool: "Casw" | "CaSnooper", data: IpcMainProcToDispWin["ca-sw-data" | "ca-snooper-data"]["data"]): void => {
    const client = g_widgets1.getRoot().getDisplayWindowClient();
    if (client.getMainProcessMode() === "web") {
        const blob = new Blob([JSON.stringify(data, null, 4)], { type: "application/json" });
        const name = `${tool}-data-${EpicsDate.fromNow().toStringAsFileName()}.json`;
        void client.getDisplayWindowFile().downloadData(blob, name, `${tool} data`, "application/json", [".json"]);
        return;
    }
    client.getIpcManager().sendFromRendererProcess("save-data-to-file", {
        displayWindowId: client.getWindowId(),
        data,
        preferredFileTypes: ["json"],
        fileName: "",
    });
};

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

/**
 * The title of the numbers of packets in the last seconds. On a busy network the table can be too short for all of them.
 *
 * @param completeSeconds for how many seconds back the table has all packets
 */
export const getCountTitle = (completeSeconds: number, seconds: number): string => {
    return completeSeconds >= seconds ? "Count"
        : `Count (only of the last ${completeSeconds.toFixed(1)} seconds, the number of entries is too small)`;
};

/**
 * Show the present traffic in the plot of the window.
 *
 * The plot follows a local PV. If the profile forbids to write PVs, this one is not written, either, and the window gets the
 * sample without it.
 */
export const plotTraffic = (countPerSecond: number): void => {
    const channels = g_widgets1.getChannelsManager();
    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
    if (displayWindowClient.allowPut()) {
        void channels.put(lastSecondCountChannelName, countPerSecond);
        return;
    }
    const ms = EpicsDate.fromNow().getEpicsTimeMs();
    const sample = { value: countPerSecond, enumChoices: [], secondsSinceEpoch: Math.floor(ms / 1000), nanoSeconds: (ms % 1000) * 1e6 };
    displayWindowClient.getIpcManager().handleMessage({
        eventName: "new-channel-data",
        data: { newDbrData: { [lastSecondCountChannelName]: [sample] } },
    });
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
