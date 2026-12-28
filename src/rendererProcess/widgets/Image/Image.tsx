import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { ImageSidebar } from "./ImageSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { AlarmOutlineStyle, BaseWidget } from "../BaseWidget/BaseWidget";
import { ChannelSeverity } from "../../../common/Epics";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary"
import { type_Image_tdl, defaultImageTdl, type_Image_roi } from "../../../common/types/type_widget_tdl";
import { ImagePlot } from "./ImagePlot";
import { getScaleWidthHeight } from "../../helperWidgets/SharedElements/Scale";

export const yAxisLabelWidth = 30;
export const yAxisTickWidth = getScaleWidthHeight();
export const xAxisLabelHeight = 30;
export const xAxisTickHeight = getScaleWidthHeight();
export const toolbarHeight = 30;
export const colorbarWidth = 50;

export class Image extends BaseWidget {
    private _regionOfInterest: type_Image_roi[] = [];
    private readonly _plot: ImagePlot;
    // the last frame arrived while nobody could see the image, it is shown when the widget is drawn again
    private _hasWaitingFrame = false;

    forceUpdate: React.Dispatch<React.SetStateAction<{}>> = () => { };

    constructor(widgetTdl: type_Image_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._plot = new ImagePlot(this);

        this._regionOfInterest = structuredClone(widgetTdl.regionsOfInterest);
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();
        if (this._hasWaitingFrame && !this.isOutOfSight()) {
            this.showNewFrame();
        }

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={this.getElementBodyRawStyle()}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        )
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdate = forceUpdate;

        const allText = this.getAllText();

        return (
            <div
                style={{
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: "visible",
                    whiteSpace: allText.wrapWord ? "normal" : "pre",
                    justifyContent: allText.horizontalAlign,
                    backgroundColor: this._getElementAreaRawBackgroundStyle(),
                    // An old picture looks like one of a lost PV. The PVs of the regions of interest do not count.
                    outline: this.getPlot().isShowingOldFrame()
                        ? AlarmOutlineStyle[ChannelSeverity.NOT_CONNECTED]
                        : this._getDisconnectOutlineStyle(this.getChannelNames().slice(0, 1)),
                    alignItems: "flex-end"
                }}
                onMouseDown={(event) => {
                    // click any place to hide config page
                    this._handleMouseDown(event);
                    if (this.getPlot().getConfigPage().showConfigPage === true) {
                        this.getPlot().getConfigPage().showConfigPage = false;
                        this.forceUpdate({});
                    }
                }}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                {this.getPlot().getElement()}
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    // -------------------- channels and data ----------------

    /**
     * @param channelNames names of the channels that have new data
     */
    mapDbrDataWitNewData = (channelNames: string[]) => {
        const plot = this.getPlot();
        plot.getRoi().updateRoisFromPvs();

        // the pixels stay the same when only a region of interest has changed, and while the image is paused
        const imageChannelName = g_widgets1.getChannelsManager().keyFor(this.getChannelNames()[0]);
        if (imageChannelName === undefined || !channelNames.includes(imageChannelName)) {
            return;
        }
        if (plot.playing || !plot.hasImage()) {
            this.showNewFrame();
        }
    }

    /** A page of a Group that is not selected, or a rule, hides the image. */
    private isOutOfSight = () => this.isHidden() || this.isInvisible();

    /** The calculation of the pixels takes long, so it waits until somebody can see the image. */
    private showNewFrame = () => {
        this._hasWaitingFrame = this.isOutOfSight();
        if (!this._hasWaitingFrame) {
            this.getPlot().mapDbrDataWitNewData();
        }
    }

    /**
     * The first name is the image channel, an empty text if there is none.
     * It is followed by the PVs of the regions of interest.
     */
    processChannelNames() {
        const roiPvNames = this.getRegionsOfInterest()
            .flatMap((roi) => [roi["xPv"], roi["yPv"], roi["widthPv"], roi["heightPv"]])
            .filter((name) => name !== "");
        const imageChannelName = this.getChannelNamesLevel0()[0];
        if (imageChannelName !== undefined || roiPvNames.length > 0) {
            this.setChannelNamesLevel0([imageChannelName ?? "", ...roiPvNames]);
        }

        super.processChannelNames();
    }

    /**
     * Name of a region of interest PV with the macros expanded, as it was used to create the channel.
     */
    expandRoiPvName = (pvName: string): string => {
        const index = this.getChannelNamesLevel1().indexOf(pvName);
        return this.getChannelNamesLevel3()[index] ?? pvName;
    }

    // --------------------- getters -----------------------

    getRegionsOfInterest = () => {
        return this._regionOfInterest;
    };

    getPlot = () => {
        return this._plot;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Image_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultImageTdl["type"]);
        return structuredClone({
            ...defaultImageTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Image.generateDefaultTdl;

    getTdlCopy(newKey?: boolean): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        // only the image channel, the others belong to the regions of interest
        result["channelNames"] = result["channelNames"].slice(0, 1).filter((name: string) => name !== "");
        result["regionsOfInterest"] = structuredClone(this.getRegionsOfInterest());
        return result;
    }

    // --------------------- sidebar --------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ImageSidebar(this);
        }
    }

    // ----------------------- mode ---------------------------

    jobsAsEditingModeBegins(): void {
        super.jobsAsEditingModeBegins();
        this._hasWaitingFrame = false;
        this.getPlot().resetScene();
    }

    jobsAsOperatingModeBegins(): void {
        super.jobsAsOperatingModeBegins();
        this.getPlot().resetScene();
        this.getPlot().applySettings();
        // The image of an Embedded Display may be on the screen elsewhere already. Then the channel has the present
        // frame, and an idle camera does not send another one.
        const channel = g_widgets1.getChannelsManager().findChannel(this.getChannelNames()[0] ?? "");
        if (channel?.isConnected() && this.getPlot().getImageValue() !== undefined) {
            this.showNewFrame();
        }
    }
}
