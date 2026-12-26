import * as React from "react";
import type { ImagePlot } from "./ImagePlot";
import { toolbarHeight } from "./Image";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { colorMapNames } from "./ImageColorMapData";

/**
 * The bottom config bar (toolbar) and the config page overlay
 * for the Image widget.  Holds a reference to the parent ImagePlot
 * for accessing image state and triggering re-renders.
 */
export class ImageConfigPage {

    private readonly _plot: ImagePlot;

    showConfigPage: boolean = false;

    setHintText: React.Dispatch<React.SetStateAction<string>> = () => { };
    setXyzCursorValues: React.Dispatch<React.SetStateAction<[number | string, number | string, number | string]>> = () => { };

    constructor(plot: ImagePlot) {
        this._plot = plot;
    }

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
                        flexDirection: "row",
                        justifyContent: "flex-start",
                        alignItems: "center",
                    }}
                >
                    {/* gear icon */}
                    <img
                        width={toolbarHeight}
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
                    {/* hint text */}
                    <this._ElementHintText />
                </div>
                {/* cursor readout */}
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
                    padding: 20,
                    boxSizing: "border-box",
                    textShadow: `-0.5px -0.5px 0 white, 0.5px -0.5px 0 white, -0.5px 0.5px 0 white, 0.5px 0.5px 0 white`,
                    zIndex: 100,
                    background: "rgba(255, 255, 255, 0.15)",
                    backdropFilter: "blur(2px) saturate(180%)",
                    border: "1px solid rgba(255, 255, 255, 0.8)",
                    borderRadius: "2rem",
                    boxShadow: "0 8px 32px rgba(31, 38, 135, 0.2), inset 0 4px 20px rgba(255, 255, 255, 0.3)",
                    overflow: "hidden",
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
                    alignItems: "center"
                }}
            >
                {/* z min input box */}
                <form
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        marginRight: 5,
                    }}

                    onMouseOver={() => {
                        this.setHintText("Color map lowest value" + (autoZ ? " (auto)" : ""))
                    }}

                    onMouseLeave={() => {
                        this.setHintText("")
                    }}

                    onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                        e.preventDefault();
                        const value = parseFloat(zMin);
                        if (isNaN(value)) {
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
                    onMouseOver={() => {
                        this.setHintText("Color map highest value" + (autoZ ? " (auto)" : ""))
                    }}

                    onMouseLeave={() => {
                        this.setHintText("")
                    }}

                    onSubmit={(e) => {
                        e.preventDefault();
                        const value = parseFloat(zMax);
                        if (isNaN(value)) {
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
                    const text = plot.getMainWidget().getText();
                    const info = plot.getImageInfo();
                    plot.setImageInfo({
                        ...info,
                        imageShownXmin: text["xMin"],
                        imageShownXmax: text["xMax"],
                        imageShownYmin: text["yMin"],
                        imageShownYmax: text["yMax"],
                    });
                    plot.updateImageView();
                }}
            >
                <img
                    src={`${getBasePath()}/webpack/resources/webpages/scale-y.svg`}
                    width={toolbarHeight}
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
                    width={toolbarHeight}
                />
            </div>
        );
    };

    private _ElementPlayPauseButton = () => {
        const [playing, setPlayingState] = React.useState(this.getPlot().playing);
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
                    setPlayingState(!playing);
                    this.setHintText(!playing ? "Stop image update" : "Start image update");
                }}
            >
                <img
                    src={playing ? `${getBasePath()}/webpack/resources/webpages/pause.svg` : `${getBasePath()}/webpack/resources/webpages/play.svg`}
                    width={toolbarHeight}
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
                    color: "rgba(150,150,150,1)"
                }}
            >
                {hintText}
            </div>
        );
    };

    private _ElementCursorReadout = () => {
        const [values, setValues] = React.useState<[number | string, number | string, number | string]>([-10000, -10000, -10000]);
        this.setXyzCursorValues = setValues;

        // Mouse is outside the image data area → show nothing
        if (values[0] === -10000) {
            return null;
        }

        return (
            <div
                style={{
                    whiteSpace: "nowrap"
                }}
            >
                ({values[0]}, {values[1]}, {values[2]})
            </div>
        );
    };

    // ------------------ config page elements -----------------

    /** A text input for one side of the visible range. */
    private _ElementRangeInput = ({ label, limit }: {
        label: string;
        limit: "imageShownXmin" | "imageShownXmax" | "imageShownYmin" | "imageShownYmax";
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
                        if (isNaN(value)) {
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
        const [colorMap, setColorMap] = React.useState(this.getPlot().getImageInfo().colorMap);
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
                        value={colorMap}
                        onChange={(event) => {
                            setColorMap(event.target.value);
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

    /**
     * Reset view to show the full image, fitted maximally into the plot
     * region while keeping 1:1 pixel aspect ratio.
     *
     * If the image is wider than the plot region (relative to height),
     * it fills the full width and there is free space above it.
     * If taller, it fills the full height and the free space is on its right.
     */
    resetViewToFull = () => {
        const plot = this.getPlot();
        const info = plot.getImageInfo();
        const { imageWidth, imageHeight, xBinning, yBinning } = info;
        if (imageWidth <= 0 || imageHeight <= 0) {
            return;
        }

        // Full detector dimensions (each data pixel covers binning×binning detector pixels)
        const fullWidth = imageWidth * xBinning;
        const fullHeight = imageHeight * yBinning;

        const plotW = plot.getPlotWidth();
        const plotH = plot.getPlotHeight();
        if (plotW <= 0 || plotH <= 0) {
            return;
        }

        // How many detector pixels per screen pixel in each direction
        // if we tried to fit the full image into the plot dimension
        const scaleX = fullWidth / plotW;    // det-px per screen-px if fit width
        const scaleY = fullHeight / plotH;   // det-px per screen-px if fit height

        // Use the larger scale so the entire image fits
        const scale = Math.max(scaleX, scaleY);

        // Visible range in image-pixel units
        const visibleW = plotW * scale;
        const visibleH = plotH * scale;

        // Anchor the image at the bottom-left corner of the plot region.
        // The binding axis starts at 0; the other axis also starts at 0
        // and extends by the visible range (which may exceed the image size).
        plot.setImageInfo({
            ...info,
            imageShownXmin: 0,
            imageShownXmax: visibleW,
            imageShownYmin: 0,
            imageShownYmax: visibleH,
        });

        plot.updateImageView();
    };

    /**
     * Toggle play/pause. When pausing, back up current data so the
     * frozen frame keeps displaying.  When resuming, immediately
     * reprocess with the latest live data and re-render.
     */
    setPlaying = (playing: boolean) => {
        const plot = this.getPlot();
        if (plot.playing === playing) {
            return;
        }
        if (playing === false) {
            // Freeze: snapshot current data so the paused frame persists
            plot.imageValueBackup = structuredClone(plot.getImageValue());
            plot.imageDimensionsBackup = plot.extractImageInfo();
        } else {
            // Resume: clear backup so getImageValue() reads live channel data
            plot.imageValueBackup = undefined;
            plot.imageDimensionsBackup = undefined;
        }
        plot.playing = playing;

        if (playing === true) {
            // Immediately refresh with the newest data and current config
            plot.updateImageView();
        }
    };

    // ------------------- getters -------------------

    getPlot = () => {
        return this._plot;
    }
}
