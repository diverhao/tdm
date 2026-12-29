import * as React from "react";
import type { ImagePlot } from "./ImagePlot";
import { toolbarHeight } from "./Image";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { colorMapNames } from "./ImageColorMapData";
import { parseImageLimit } from "./ImageIntensity";

const oppositeLimits = {
    imageShownXmin: "imageShownXmax",
    imageShownXmax: "imageShownXmin",
    imageShownYmin: "imageShownYmax",
    imageShownYmax: "imageShownYmin",
} as const;

type CursorValues = [number, number, number | string] | undefined;

/**
 * The bottom config bar (toolbar) and the config page overlay
 * for the Image widget.  Holds a reference to the parent ImagePlot
 * for accessing image state and triggering re-renders.
 */
export class ImageConfigPage {

    private readonly _plot: ImagePlot;

    showConfigPage: boolean = false;

    setHintText: React.Dispatch<React.SetStateAction<string>> = () => { };
    setXyzCursorValues: React.Dispatch<React.SetStateAction<CursorValues>> = () => { };

    constructor(plot: ImagePlot) {
        this._plot = plot;
    }

    /** Leave at least half of a narrow toolbar for the two inputs and the checkbox. */
    private iconWidth = () => Math.min(toolbarHeight, this.getPlot().getMainWidget().getStyle().width / 8);

    /** With no room next to the buttons, show the current hint or readout above them. */
    private statusStyle = (): React.CSSProperties => ({
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        pointerEvents: "none",
        ...(this.getPlot().getMainWidget().getStyle().width < 400
            ? { position: "absolute", right: 0, bottom: toolbarHeight, maxWidth: "100%", backgroundColor: "white" }
            : {}),
    });

    ElementConfigBar = () => {

        // hide config bar in editing mode
        const display = g_widgets1.isEditing() === true ? "none" : "inline-flex";

        return (
            <div
                style={{
                    width: "100%",
                    height: toolbarHeight,
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                }}
            >
                <div
                    style={{
                        display: display,
                        maxWidth: "100%",
                        flexShrink: 0,
                        flexDirection: "row",
                        justifyContent: "flex-start",
                        alignItems: "center",
                    }}
                >
                    {/* gear icon */}
                    <img
                        width={this.iconWidth()}
                        src={`${getBasePath()}/webpack/resources/webpages/settings.svg`}
                        onMouseDown={(event) => {
                            if (event.button !== 0) {
                                return;
                            }
                            event.stopPropagation();
                            this.showConfigPage = !this.showConfigPage;
                            this.getPlot().getMainWidget().forceUpdate({});
                        }}
                        onMouseOver={() => this.setHintText("More options")}
                        onMouseLeave={() => this.setHintText("")}
                    />
                    {/* Z-range inputs, they start with the settings of the display each time it is operated */}
                    <this._ElementZrangeInputs key={display} />
                    {/* set manual XY range */}
                    <this._ElementSetXyRangeButton />
                    {/* reset to full view */}
                    <this._ElementResetViewButton />
                    {/* play / pause */}
                    <this._ElementPlayPauseButton />
                </div>
                {/* Keep hover text out of the row of buttons so they stay under the pointer. */}
                {display !== "none" && <this._ElementHintText />}
                <this._ElementCursorReadout />
            </div>
        );
    };

    ElementConfigPage = () => {
        if (!this.showConfigPage) {
            return null;
        }

        return (
            // glass-looking feel
            <div
                style={{
                    position: "absolute",
                    top: 5,
                    left: 5,
                    maxWidth: "calc(100% - 10px)",
                    maxHeight: "calc(100% - 10px)",
                    padding: 20,
                    boxSizing: "border-box",
                    textShadow: `-0.5px -0.5px 0 white, 0.5px -0.5px 0 white, -0.5px 0.5px 0 white, 0.5px 0.5px 0 white`,
                    zIndex: 100,
                    background: "rgba(255, 255, 255, 0.15)",
                    backdropFilter: "blur(2px) saturate(180%)",
                    border: "1px solid rgba(255, 255, 255, 0.8)",
                    borderRadius: "2rem",
                    boxShadow: "0 8px 32px rgba(31, 38, 135, 0.2), inset 0 4px 20px rgba(255, 255, 255, 0.3)",
                    overflow: "auto",
                }}
                onMouseDown={(event) => event.stopPropagation()}
            >
                {/* ::after pseudo-element equivalent */}
                <div
                    style={{
                        content: "''",
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        height: "100%",
                        background: "rgba(255, 255, 255, 0.1)",
                        borderRadius: "2rem",
                        backdropFilter: "blur(1px)",
                        boxShadow: "inset -10px -8px 0px -11px rgba(255, 255, 255, 1), inset 0px -9px 0px -8px rgba(255, 255, 255, 1)",
                        opacity: 0.6,
                        zIndex: -1,
                        filter: "blur(1px) drop-shadow(10px 4px 6px black) brightness(115%)",
                        pointerEvents: "none",
                    }}
                />
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        position: "relative",
                        zIndex: 1,
                    }}
                >
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "column",
                            width: "100%"
                        }}
                    >
                        <this._ElementRangeInput label="X min" limit="imageShownXmin" />
                        <this._ElementRangeInput label="X max" limit="imageShownXmax" />
                    </div>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "column",
                            width: "100%"
                        }}
                    >
                        <this._ElementRangeInput label="Y min" limit="imageShownYmin" />
                        <this._ElementRangeInput label="Y max" limit="imageShownYmax" />
                    </div>
                    <this._ElementColorMapSelection />
                </div>
            </div>
        );
    };

    // ------------------ config bar elements --------------------

    /**
     * Z-range (intensity) input controls in the toolbar.
     *
     * Provides two text inputs for zMin/zMax and an autoZ checkbox:
     * - **autoZ on:** zMin/zMax are auto-computed from image data each frame.
     *   Inputs display the live values but are read-only and greyed out.
     * - **autoZ off:** user edits zMin/zMax manually. On submit the new
     *   values are written to `imageInfo` and the color map re-applied.
     */
    private _ElementZrangeInputs = () => {
        const plot = this.getPlot();
        const info = plot.getImageInfo();

        // always text
        const [zMin, setZmin] = React.useState(`${info.zMin}`);
        const [zMax, setZmax] = React.useState(`${info.zMax}`);
        const [autoZ, setAutoZ] = React.useState(info.autoZ);
        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    minWidth: 0,
                    alignItems: "center"
                }}
            >
                {/* z min input box */}
                <form
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        marginRight: 5,
                        minWidth: 0,
                    }}

                    onMouseOver={() => {
                        this.setHintText("Color map lowest value" + (autoZ ? " (auto)" : ""))
                    }}

                    onMouseLeave={() => {
                        this.setHintText("")
                    }}

                    onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                        e.preventDefault();
                        const value = parseImageLimit(zMin);
                        if (value === undefined) {
                            setZmin(`${plot.getImageInfo().zMin}`);
                            return;
                        }
                        plot.setImageInfo({
                            ...plot.getImageInfo(),
                            zMin: value
                        });
                        this.getPlot().updateImageView();
                    }}
                >
                    <input
                        style={{
                            width: "3em",
                            minWidth: 0,
                            outline: "none",
                            border: "solid 1px black",
                            color: autoZ ? "rgba(180,180,180,1)" : "black",
                            cursor: autoZ ? "not-allowed" : "auto"
                        }}
                        value={autoZ ? plot.getImageInfo().zMin : zMin}
                        type="text"
                        readOnly={autoZ}

                        onChange={(e) => {
                            setZmin(e.target.value)
                        }}

                        onBlur={() => {
                            if (`${plot.getImageInfo().zMin}` !== zMin) {
                                setZmin(`${plot.getImageInfo().zMin}`);
                            }
                        }}
                    />
                </form>

                {/* z max input box */}
                <form
                    style={{ display: "inline-flex", minWidth: 0 }}
                    onMouseOver={() => {
                        this.setHintText("Color map highest value" + (autoZ ? " (auto)" : ""))
                    }}

                    onMouseLeave={() => {
                        this.setHintText("")
                    }}

                    onSubmit={(e) => {
                        e.preventDefault();
                        const value = parseImageLimit(zMax);
                        if (value === undefined) {
                            setZmax(`${plot.getImageInfo().zMax}`);
                            return;
                        }

                        plot.setImageInfo({
                            ...plot.getImageInfo(),
                            zMax: value,
                        });
                        this.getPlot().updateImageView();
                    }}
                >
                    <input
                        style={{
                            width: "3em",
                            minWidth: 0,
                            outline: "none",
                            border: "solid 1px black",
                            color: autoZ ? "rgba(180,180,180,1)" : "black",
                            cursor: autoZ ? "not-allowed" : "auto"
                        }}

                        value={autoZ ? plot.getImageInfo().zMax : zMax}
                        type="text"
                        readOnly={autoZ}

                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                            setZmax(e.target.value)
                        }}

                        onBlur={() => {
                            if (`${plot.getImageInfo().zMax}` !== zMax) {
                                setZmax(`${plot.getImageInfo().zMax}`);
                            }
                        }}
                    />
                </form>

                {/* auto Z check box */}
                <input
                    type="checkbox"
                    checked={autoZ}
                    onMouseOver={() => {
                        this.setHintText("Color map value auto range")
                    }}
                    onMouseLeave={() => {
                        this.setHintText("")
                    }}
                    onChange={() => {
                        const newAutoZ = !autoZ;
                        plot.setImageInfo({
                            ...plot.getImageInfo(),
                            autoZ: newAutoZ
                        });

                        setAutoZ(newAutoZ);

                        if (newAutoZ === false) {
                            // Switching to manual: seed inputs with the current auto-computed values
                            setZmin(`${plot.getImageInfo().zMin}`);
                            setZmax(`${plot.getImageInfo().zMax}`);
                        }

                        plot.updateImageView();
                    }}
                />
            </div>
        );
    };

    /**
     * Set the X and Y ranges according to the static text["xMin/xMax/yMin/yMax"]
     */
    private _ElementSetXyRangeButton = () => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center"
                }}
                onMouseOver={() => {
                    this.setHintText("Set XY to original range")
                }}
                onMouseLeave={() => {
                    this.setHintText("")
                }}
                onMouseDown={(event) => {
                    if (event.button !== 0) {
                        return;
                    }
                    const plot = this.getPlot();
                    plot.resetAxes();
                    plot.updateImageView();
                }}
            >
                <img
                    src={`${getBasePath()}/webpack/resources/webpages/scale-y.svg`}
                    width={this.iconWidth()}
                />
            </div>
        );
    };

    private _ElementResetViewButton = () => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center"
                }}
                onMouseOver={() => {
                    this.setHintText("See full image")
                }}
                onMouseLeave={() => {
                    this.setHintText("")
                }}
                onMouseDown={(event) => {
                    if (event.button === 0) {
                        this.resetViewToFull();
                    }
                }}
            >
                <img
                    src={`${getBasePath()}/webpack/resources/webpages/scale-2y.svg`}
                    width={this.iconWidth()}
                />
            </div>
        );
    };

    private _ElementPlayPauseButton = () => {
        const [, forceUpdate] = React.useState({});
        // each time the display is operated, the image starts to play again
        const { playing } = this.getPlot();
        return (
            <div
                style={{ display: "inline-flex", justifyContent: "center", alignItems: "center" }}
                onMouseOver={() => this.setHintText(playing ? "Stop image update" : "Start image update")}
                onMouseLeave={() => this.setHintText("")}
                onMouseDown={(event) => {
                    if (event.button !== 0) {
                        return;
                    }
                    this.setPlaying(!playing);
                    forceUpdate({});
                    this.setHintText(!playing ? "Stop image update" : "Start image update");
                }}
            >
                <img
                    src={playing ? `${getBasePath()}/webpack/resources/webpages/pause.svg` : `${getBasePath()}/webpack/resources/webpages/play.svg`}
                    width={this.iconWidth()}
                />
            </div>
        );
    };

    private _ElementHintText = () => {
        const [hintText, setHintText] = React.useState("");
        this.setHintText = setHintText;
        return (
            <div
                style={{
                    ...this.statusStyle(),
                    color: "rgba(150,150,150,1)",
                    marginRight: "auto",
                }}
            >
                {hintText}
            </div>
        );
    };

    private _ElementCursorReadout = () => {
        const [values, setValues] = React.useState<CursorValues>(undefined);
        this.setXyzCursorValues = setValues;

        // Mouse is outside the image data area → show nothing
        if (values === undefined) {
            return null;
        }

        return (
            <div style={this.statusStyle()}>
                ({values[0]}, {values[1]}, {values[2]})
            </div>
        );
    };

    // ------------------ config page elements -----------------

    /** A text input for one side of the visible range. */
    private _ElementRangeInput = ({ label, limit }: {
        label: string;
        limit: keyof typeof oppositeLimits;
    }) => {
        const plot = this.getPlot();
        // undefined while the user does not edit the box: it then follows the image, also when that is zoomed with the mouse
        const [typedText, setTypedText] = React.useState<string | undefined>(undefined);
        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    width: "100%",
                    marginBottom: 3,
                    alignItems: "center"
                }}
            >
                <div>{label}</div>
                <form
                    onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                        e.preventDefault();
                        const value = parseFloat(typedText ?? "");
                        setTypedText(undefined);
                        // nothing can be drawn in a range without a size
                        if (!Number.isFinite(value) || value === plot.getImageInfo()[oppositeLimits[limit]]) {
                            return;
                        }
                        plot.setImageInfo({
                            ...plot.getImageInfo(),
                            [limit]: value,
                        });
                        plot.updateImageView();
                    }}
                >
                    <input
                        style={{
                            width: "5em",
                            outline: "none",
                            border: "none"
                        }}
                        value={typedText ?? `${plot.getImageInfo()[limit]}`}
                        type="text"
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                            setTypedText(e.target.value)
                        }}
                        onBlur={() => {
                            setTypedText(undefined);
                        }}
                    />
                </form>
            </div>
        );
    };

    /**
     * Dropdown selector for choosing the active color map.
     */
    private _ElementColorMapSelection = () => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    width: "100%",
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        width: "100%",
                    }}
                >
                    <div>Color map </div>
                    <select
                        style={{
                            width: "8em",
                            outline: "none",
                            border: "none",
                        }}
                        id="myDropdown"
                        value={this.getPlot().getImageInfo().colorMap}
                        onChange={(event) => {
                            this.switchColorMap(event.target.value);
                        }}
                    >
                        {colorMapNames.map((key) => {
                            return (
                                <option key={key} value={key}>
                                    {key.toUpperCase()}
                                </option>
                            );
                        })}
                    </select>
                </div>
            </div>
        );
    };

    // ---------------------- helpers ------------------------

    /**
     * Switch the active color map, and draw the image again with its colors.
     */
    switchColorMap = (newColorMap: string) => {
        const plot = this.getPlot();
        plot.setImageInfo({ ...plot.getImageInfo(), colorMap: newColorMap });
        plot.updateImageView();
    };

    /** Fit all rows and columns, preserving square detector pixels for the native pixel window. */
    resetViewToFull = () => {
        const plot = this.getPlot();
        const { left, right, top, bottom } = plot.getFrameAxes();
        const plotW = plot.getPlotWidth(), plotH = plot.getPlotHeight();
        if (plotW <= 0 || plotH <= 0) {
            return;
        }
        if (plot.getMainWidget().getText().axisMode === "fixed") {
            plot.resetAxes();
        } else {
            const scale = Math.max(Math.abs(right - left) / plotW, Math.abs(bottom - top) / plotH);
            const endX = left + Math.sign(right - left) * plotW * scale;
            const endY = top + Math.sign(bottom - top) * plotH * scale;
            plot.setImageInfo({
                ...plot.getImageInfo(),
                imageShownXmin: Math.min(left, endX), imageShownXmax: Math.max(left, endX),
                imageShownYmin: Math.min(top, endY), imageShownYmax: Math.max(top, endY),
            });
        }
        plot.updateImageView();
    };

    /**
     * Toggle play/pause. When pausing, the frame on the screen stays.
     * When resuming, immediately process the latest live data and re-render.
     */
    setPlaying = (playing: boolean) => {
        const plot = this.getPlot();
        if (plot.playing === playing) {
            return;
        }
        plot.playing = playing;

        if (playing === true) {
            plot.mapDbrDataWitNewData();
            plot.getMainWidget().forceUpdate({});
        }
    };

    // ------------------- getters -------------------

    getPlot = () => {
        return this._plot;
    }
}
