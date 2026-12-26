import { g_widgets1, getMouseEventClientX, getMouseEventClientY } from "../../global/GlobalVariables";
import { Log } from "../../../common/Log";
import { Table } from "../../widgets/Table/Table";
import { BaseWidget } from "../../widgets/BaseWidget/BaseWidget";
import { CaSnooper } from "../../widgets/CaSnooper/CaSnooper";
import { Casw } from "../../widgets/Casw/Casw";
import { ChannelGraph } from "../../widgets/ChannelGraph/ChannelGraph";
import { DataViewer } from "../../widgets/DataViewer/DataViewer";
import { FileConverter } from "../../widgets/FileConverter/FileConverter";
import { LogViewer } from "../../widgets/LogViewer/LogViewer";
import { Probe } from "../../widgets/Probe/Probe";
import { ProfilesViewer } from "../../widgets/ProfilesViewer/ProfilesViewer";
import { PvMonitor } from "../../widgets/PvMonitor/PvMonitor";
import { PvTable } from "../../widgets/PvTable/PvTable";
import { SeqGraph } from "../../widgets/SeqGraph/SeqGraph";
import { TdlViewer } from "../../widgets/TdlViewer/TdlViewer";
import { TextEditor } from "../../widgets/TextEditor/TextEditor";
import { XYPlot } from "../../widgets/XYPlot/XYPlot";
import { isWidgetAt } from "../../widgets/isWidgetAt";
import { isNumericText } from "../../../common/Epics";
import { DisplayWindowClient } from "./DisplayWindowClient";

/** The first name of a real channel, "" if there is none. A name that is a number is a constant. */
const getFirstNonEmptyChannelName = (channelNames: string[]): string => {
    return channelNames.find(channelName => channelName.trim() !== "" && !isNumericText(channelName)) ?? "";
};

/** Let the context menu offer "copy" for the text that is selected on the page */
const getSelectionOptions = () => {
    const selectedText = window.getSelection()?.toString();
    return { textSelected: (selectedText ?? "").length > 0, selectedText };
};

/** The element under the mouse and all elements around it, from the inside to the outside */
function* elementsAround(target: EventTarget | null): Generator<HTMLElement | SVGElement> {
    let element = target;
    while (element !== null && (element instanceof HTMLElement || element instanceof SVGElement)) {
        yield element;
        element = element.parentElement;
    }
}

const isPlotOfDataViewer = (element: Element) => element.id.startsWith("DataViewerPlot-");

/**
 * Handles the mouse events of the whole window. <br>
 *
 * The left button is handled in each widget, which is more efficient.
 */
export class DisplayWindowEvent {
    private readonly _displayWindowClient: DisplayWindowClient;

    constructor(displayWindowClient: DisplayWindowClient) {
        this._displayWindowClient = displayWindowClient;
    }

    startToListenMouseEvents = () => {
        if (this.getDisplayWindowClient().getMainProcessMode() === "web") {
            // prevent all kinds of default context menus
            window.addEventListener("contextmenu", (event: MouseEvent) => event.preventDefault());
        } else {
            window.addEventListener("mousedown", this.moveWindowWithMiddleButton);
        }
        window.addEventListener("mousedown", this.handleMouseDown);
        window.addEventListener("mousemove", this.moveChannelNamePeekDiv);
        window.addEventListener("mouseup", this.handleMouseUp);
        window.addEventListener("wheel", this.zoomWindowWithWheel);
    };

    getDisplayWindowClient = () => {
        return this._displayWindowClient;
    };

    // ------------------- middle button: move window -------------------

    private moveWindowWithMiddleButton = (event: MouseEvent) => {
        if (event.button !== 1) {
            return;
        }

        const handleMouseMove = (event: MouseEvent) => {
            // remove the "Channel Name Peek Div"
            if (g_widgets1 === undefined) {
                return;
            }
            g_widgets1.getRoot().getPeekComponents().removeChannelNamePeekDiv();
            this.getDisplayWindowClient().moveWindow(event.movementX, event.movementY);
        };

        const handleMouseUp = () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);

            document.body.removeEventListener('mouseenter', handleMouseUp);
            document.body.removeEventListener('mouseleave', handleMouseUp);
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        document.body.addEventListener('mouseenter', handleMouseUp);
        document.body.addEventListener('mouseleave', handleMouseUp);
    };

    // ----------- middle and right button in operating mode -----------

    /**
     * In operating mode, all the mouse events on the readback-type widgets are ignored. In this way widgets can be
     * stacked, and a write-type widget works even if there is a readback-type widget on top of it. But the middle and
     * right buttons must also work on the readback-type widgets. So these buttons are ignored in BaseWidget and
     * Canvas, and handled here for all widgets.
     *
     * Middle button: show the channel name of the first widget under the mouse that has one.
     *
     * Right button: show the context menu.
     *  - always from "Edit Display" to "Help"
     *  - on an <input /> or <textarea /> element, also copy/paste/cut
     *  - on a special widget, e.g. "Scaled Slider", also the entries of this widget, e.g. "Settings"
     */
    private handleMouseDown = (event: MouseEvent) => {
        // if this window is inside an iframe, focus this iframe first, so, focus it anyway
        window.focus();

        if (event.button !== 1 && event.button !== 2) {
            return;
        }
        if (g_widgets1 === undefined || g_widgets1.isEditing()) {
            return;
        }

        // prevent focusing the input box, e.g. in the TextEntry widget
        event.preventDefault();
        if (event.button === 1) {
            this.showChannelNamePeekDiv(event);
        } else {
            this.showContextMenu(event);
        }
    };

    /** The topmost widget under the mouse that has at least one channel, or the widget that fills a utility window */
    private findWidget = (event: MouseEvent): BaseWidget | undefined => {
        const widgets = [...g_widgets1.getWidgets().values()].filter(widget => widget instanceof BaseWidget);
        if (this.getDisplayWindowClient().getIsUtilityWindow() === true) {
            // the first widget fills the utility window, it may be followed by a plot that it uses
            return widgets[0];
        }

        const pointerX = getMouseEventClientX(event);
        const pointerY = getMouseEventClientY(event);
        return widgets.findLast(widget => {
            // only when this widget has a channel
            // read and write types widgets are treated the same by mid and right buttons
            // so that the mid button and Probe show the same PV
            return isWidgetAt(widget, pointerX, pointerY) && (getFirstNonEmptyChannelName(widget.getChannelNames()) !== ""
                || widget instanceof ChannelGraph
                || widget instanceof PvMonitor
                || widget instanceof Probe);
        });
    };

    private showChannelNamePeekDiv = (event: MouseEvent) => {
        const widget = this.findWidget(event);
        if (widget === undefined || widget instanceof PvTable) {
            return;
        }
        const channelNames = widget.getChannelNames();
        const channelName = widget instanceof XYPlot
            // all channel names for XYPlot, it does not have rule
            ? channelNames
            // without the window ID of a virtual PV
            : getFirstNonEmptyChannelName(channelNames).split("@")[0];
        g_widgets1.getRoot().getPeekComponents().createChannelNamePeekDiv(getMouseEventClientX(event), getMouseEventClientY(event), channelName);
    };

    private showContextMenu = (event: MouseEvent) => {
        const displayWindowClient = this.getDisplayWindowClient();
        const position: [number, number] = [event.clientX, event.clientY];

        const promptElement = document.getElementById(displayWindowClient.getPrompt().getId());
        for (const element of elementsAround(event.target)) {
            if (element === promptElement) {
                displayWindowClient.showContextMenu("Canvas", position, getSelectionOptions());
                return;
            }
            if (isPlotOfDataViewer(element)) {
                // the plot itself handles the right button, it moves the curves up and down
                return;
            }
        }

        const widget = this.findWidget(event);
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
            // copy/paste/cut, no matter if a widget is found
            displayWindowClient.showContextMenu(widget?.getWidgetKey() ?? "", position, { inputElementFocused: true });
            return;
        }

        const options = widget && this.calcContextMenuOptions(widget, event);
        if (widget !== undefined && options !== undefined) {
            displayWindowClient.showContextMenu(widget.getWidgetKey(), position, options);
        } else {
            displayWindowClient.showContextMenu("Canvas", position, {});
        }
    };

    /** What the menu of this widget shows in addition, or undefined for the menu of the Canvas */
    private calcContextMenuOptions = (widget: BaseWidget, event: MouseEvent): Record<string, any> | undefined => {
        const pointerX = getMouseEventClientX(event);
        const pointerY = getMouseEventClientY(event);

        if (widget instanceof TdlViewer
            || widget instanceof TextEditor
            || widget instanceof ProfilesViewer
            || widget instanceof SeqGraph
        ) {
            return getSelectionOptions();
        }
        if (widget instanceof PvMonitor || widget instanceof FileConverter) {
            // copy/save the data of the table
            return widget.mouseEventInsideTable(pointerX, pointerY)
                ? { contextMenuTexts: Object.keys(widget.mouseRightButtonDownContextMenuActions) }
                : undefined;
        }
        if (widget instanceof LogViewer
            || widget instanceof CaSnooper
            || widget instanceof Casw
            || widget instanceof Table
        ) {
            // copy/save the data of the table, CaSnooper and Casw can do this only for the raw data
            const hasTableData = !(widget instanceof CaSnooper || widget instanceof Casw) || widget.bottomView === "raw-data";
            return widget.mouseEventInsideTable(pointerX, pointerY) && hasTableData
                ? { contextMenuTexts: Object.keys(widget.mouseRightButtonDownContextMenuActions) }
                : getSelectionOptions();
        }
        if (widget instanceof ChannelGraph) {
            return { showChannelGraphOptions: true };
        }
        if (widget instanceof DataViewer && this.getDisplayWindowClient().getIsUtilityWindow() === true) {
            return { isUtilityWindow: true };
        }
        return {};
    };

    // --------------------- channel name peek div ---------------------

    /** It follows the mouse as long as the middle button is down. */
    private moveChannelNamePeekDiv = (event: MouseEvent) => {
        if (g_widgets1 === undefined) {
            return;
        }
        const peekComponents = g_widgets1.getRoot().getPeekComponents();
        if (peekComponents.getChannelNamePeekDivId() !== "") {
            peekComponents.moveChannelNamePeekDiv(getMouseEventClientX(event), getMouseEventClientY(event));
        }
    };

    private handleMouseUp = (event: MouseEvent) => {
        if (g_widgets1 === undefined) {
            return;
        }
        g_widgets1.getRoot().getPeekComponents().removeChannelNamePeekDiv();

        // mid-button down causes the input element focused in e.g. TextEntry widget
        // blur this element upon button up
        if (event.button === 1) {
            const focusedElement = document.activeElement;
            if (focusedElement instanceof HTMLInputElement) {
                focusedElement.blur()
            }
        }
    };

    // -------------------- Ctrl + wheel: zoom window --------------------

    private zoomWindowWithWheel = (event: WheelEvent) => {
        Log.debug("scrolling", event.deltaX, event.deltaY);
        if (!event.ctrlKey) {
            return;
        }
        // in the plot of a DataViewer, Ctrl + wheel zooms the curves
        for (const element of elementsAround(event.target)) {
            if (isPlotOfDataViewer(element)) {
                return;
            }
        }

        const displayWindowClient = this.getDisplayWindowClient();
        if (displayWindowClient.getWindowId() !== "" && event.deltaY !== 0) {
            displayWindowClient.getIpcManager().sendFromRendererProcess("zoom-window", {
                displayWindowId: displayWindowClient.getWindowId(),
                // scroll up is negative, zoom in; scroll down is positive, zoom out
                zoomDirection: event.deltaY > 0 ? "out" : "in",
            });
        }
    };
}
