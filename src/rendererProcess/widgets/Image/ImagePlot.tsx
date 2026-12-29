import * as React from "react";
import { colorbarWidth, Image, toolbarHeight, xAxisLabelHeight, xAxisTickHeight, yAxisLabelWidth, yAxisTickWidth } from "./Image";
import { g_widgets1 } from "../../global/GlobalVariables";
import { fixedLabelSpace, Scale } from "../../helperWidgets/SharedElements/Scale";
import type { DataTexture, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { lazyThree } from "../../lazy/lazyLibraries";
import { NDArray_ColorMode } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import { colorMapGradient, colorMapTable } from "./ImageColorMapData";
import { ImageConfigPage } from "./ImageConfigPage";
import { ImageRoi } from "./ImageRoi";
import { calcMousePosition, undoRotationOfMovement } from "../../global/PlotHelpers";
import { imageLevel, imageLimits, type ImageLimit, type ImageSample } from "./ImageIntensity";
import { WebGlStarter } from "../../global/WebGlStarter";

/** Size and format of one frame, read from the NTNDArray. */
type type_Image_dimensions = {
    /** Full image width in data pixels. */
    imageWidth: number,
    xOffset: number,
    yOffset: number,
    xReverse: boolean,
    yReverse: boolean,
    /** Full image height in data pixels. */
    imageHeight: number,
    /** NDArray color mode (mono, RGB1, RGB2, RGB3). */
    colorMode: NDArray_ColorMode,
    /** Detector pixels per data pixel along X (1 = no binning). */
    xBinning: number,
    /** Detector pixels per data pixel along Y (1 = no binning). */
    yBinning: number,
};

/**
 * Runtime image display state.
 *
 * This is the **runtime source of truth** for the image plot — it
 * describes what portion of the image is currently shown, the plot
 * region dimensions, and color-mapping parameters.
 *
 * Visible bounds are in axis units. The array dimensions describe the texture
 * and the plot dimensions describe the screen. Only the view changes on zoom.
 */
type type_Image_info = type_Image_dimensions & {
    imageShownXmin: number,
    imageShownXmax: number,
    imageShownYmin: number,
    imageShownYmax: number,
    /** Width of the plot/axis box in screen (CSS) pixels. */
    plotRegionWidth: number,
    /** Height of the plot/axis box in screen (CSS) pixels. */
    plotRegionHeight: number,
    /** Lower bound of the Z (intensity) range used for color mapping. */
    zMin: ImageLimit,
    /** Upper bound of the Z (intensity) range used for color mapping. */
    zMax: ImageLimit,
    /** When `true`, `zMin`/`zMax` are auto-computed from the image data
     *  on every frame; when `false`, they are user-specified. */
    autoZ: boolean,
    /** Name of the active color map (e.g. `"gray"`, `"jet"`, `"hot"`). */
    colorMap: string,
};

const defaultImageInfo: type_Image_info = {
    imageShownXmin: 0,
    imageShownXmax: 100,
    imageShownYmin: 0,
    imageShownYmax: 100,
    plotRegionWidth: 100,
    plotRegionHeight: 100,
    // assumed by "See full image" until the first image arrives
    xOffset: 0,
    yOffset: 0,
    xReverse: false,
    yReverse: false,
    imageWidth: 255,
    imageHeight: 255,
    colorMode: NDArray_ColorMode.mono,
    xBinning: 1,
    yBinning: 1,
    zMin: 0,
    zMax: 255,
    autoZ: true,
    colorMap: "gray",
};

/**
 * Size of the image area: what the labels, the ticks, the color bar and the toolbar leave of the widget.
 * If one side has no space left, nothing is drawn.
 */
const calcPlotRegionSize = (widgetWidth: number, widgetHeight: number) => {
    const plotRegionWidth = widgetWidth - yAxisLabelWidth - yAxisTickWidth - colorbarWidth;
    const plotRegionHeight = widgetHeight - xAxisLabelHeight - xAxisTickHeight - toolbarHeight;
    if (plotRegionWidth <= 0 || plotRegionHeight <= 0) {
        return { plotRegionWidth: 0, plotRegionHeight: 0 };
    }
    return { plotRegionWidth, plotRegionHeight };
};

/**
 * Where the pixels of an RGB image are in the data array: the distance between two rows,
 * between two columns, and between the red, green and blue sample of one pixel.
 */
const rgbLayout = (colorMode: NDArray_ColorMode, imageWidth: number, imageHeight: number) => {
    if (colorMode === NDArray_ColorMode.rgb1) {
        return { rowStep: 3 * imageWidth, columnStep: 3, colorStep: 1 };
    } else if (colorMode === NDArray_ColorMode.rgb2) {
        return { rowStep: 3 * imageWidth, columnStep: 1, colorStep: imageWidth };
    } else {
        return { rowStep: imageWidth, columnStep: 1, colorStep: imageWidth * imageHeight };
    }
};

/** The endpoints can both be finite while the span, for example 1e308 - (-1e308), overflows. */
const axisFraction = (value: number, start: number, end: number): number => {
    const span = end - start;
    const offset = value - start;
    return Number.isFinite(span) && Number.isFinite(offset) ? offset / span : (value / 2 - start / 2) / (end / 2 - start / 2);
};

const axisValue = (fraction: number, start: number, end: number): number => {
    const span = end - start;
    return Number.isFinite(span) ? start + fraction * span : (1 - fraction) * start + fraction * end;
};

/** A pixel boundary can be a few floating point steps off an integer after scaling. */
const snapToInteger = (value: number): number => {
    const nearest = Math.round(value);
    return Math.abs(value - nearest) <= 8 * Number.EPSILON * Math.max(1, Math.abs(value)) ? nearest : value;
};

const cursorCoordinate = (value: number, start: number, end: number, samples: number): number => {
    // Keep the calibration when an origin or the spacing between samples is fractional.
    const step = Math.abs(end / samples - start / samples);
    if (!Number.isInteger(start) || !Number.isInteger((end - start) / samples)) {
        // one digit more than two neighboring pixels need
        const digits = Math.ceil(-Math.log10(step)) + 1;
        return Number(value.toFixed(Math.min(100, Math.max(0, digits))));
    }
    return start < end ? Math.floor(snapToInteger(value)) : Math.ceil(snapToInteger(value)) - 1;
};

/** The usual scale expects a finite numeric span. For wider ranges use normalized ticks and exact end labels. */
const ImageScale = ({ min, max, length, position, fontSize }: {
    min: ImageLimit, max: ImageLimit, length: number, position: "bottom" | "left" | "right", fontSize: number,
}) => {
    const endpoints = typeof min === "string" || typeof max === "string" || !Number.isFinite(max - min);
    const ticks = <Scale
        min={endpoints ? 0 : Number(min)}
        max={endpoints ? 1 : Number(max)}
        numIntervals={5}
        position={position}
        show={true}
        length={length}
        scale={"Linear"}
        color={"rgba(0,0,0,1)"}
        fontSize={fontSize}
        labelSpace={fixedLabelSpace}
        compact={false}
        showTicks={true}
        showLabels={!endpoints}
        showAxis={true}
    />;
    if (!endpoints) {
        return ticks;
    }
    const vertical = position !== "bottom";
    const digits = String(min).length + String(max).length;
    return (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: position === "left" ? "row-reverse" : vertical ? "row" : "column" }}>
            {ticks}
            <div style={{
                display: "flex", justifyContent: "space-between", alignItems: "center", flexGrow: 1, overflow: "hidden",
                writingMode: vertical ? "vertical-rl" : undefined, transform: vertical ? "rotate(180deg)" : undefined,
                fontSize: Math.min(fontSize, length / (0.7 * digits)),
            }}>
                <span>{min}</span><span>{max}</span>
            </div>
        </div>
    );
};

/**
 * -----------------------------------------------------------------------------------
 * |    |   |                                                              |         |
 * | E  | E |                                                              |   E     |
 * | l  | l |                                                              |   l     |
 * | e  | e |                                                              |   e     |
 * | m  | m |                                                              |   m     |
 * | e  | e |                                                              |   e     |
 * | n  | n |                                                              |   n     |
 * | t  | t |                      ElementImage                            |   t     |
 * | Y  | Y |                                                              |   C     |
 * | L  | T |                                                              |   o     |
 * | a  | i |                                                              |   l     |
 * | b  | c |                                                              |   o     |
 * | e  | k |                                                              |   r     |
 * | l  | s |                                                              |   M     |
 * |    |   |                                                              |   a     |
 * |    |   |                                                              |   p     |
 * |---------------------------------------------------------------------------------|
 * |        |                                                              |         |
 * | E B    |                                                              |  E B    |
 * | l l    |                      ElementXTicks                           |  l l    |
 * | e a    |                                                              |  e a    |
 * | m n    |                                                              |  m n    |
 * | e k    |--------------------------------------------------------------|  e k    |
 * | n A    |                                                              |  n A    |
 * | t r    |                                                              |  t r    |
 * |   e    |                      ElementXLabel                           |    e    |
 * |   a    |                                                              |    a    |
 * |---------------------------------------------------------------------------------|
 * |                                                                                 |
 * |                               ElementControls                                   |
 * |                                                                                 |
 * -----------------------------------------------------------------------------------
 */
export class ImagePlot {
    private readonly _mainWidget: Image;

    /** Runtime source of truth for the image display state (view bounds, color map, etc.). */
    private _imageInfo: type_Image_info;

    /**
     * Data flow per frame:
     *
     * (1) mapDbrDataWitNewData() writes normalized pixel values into textureData, and marks the texture for upload
     * (2) the React render that follows calls drawImage(), it draws the textured plane through the camera
     *     frustum (field of view) onto the canvas. three.js uploads the texture to the GPU if it is marked.
     *
     * View changes (pan/zoom) only touch the frustum, there is no texture upload.
     *
     * A frame with another size gets a new textureData. drawImage() then replaces the texture and the
     * plane, the renderer with its WebGL context stays.
     *
     * Scene teardown (resetScene()): disposes and clears everything. The next frame builds it again.
     */
    /** Raw 8-bit RGBA pixel buffer (4 bytes per pixel) backing the DataTexture. */
    textureData: Uint8Array | undefined = undefined;
    /** Size and binning that `textureData` was made for. */
    private textureDimensions: type_Image_dimensions | undefined = undefined;
    /** The first texture. All tiles have the same update cycle. */
    texture: DataTexture | undefined = undefined;
    /** A single plane for ordinary images, several for an image wider or taller than a GPU texture. */
    private tiles: {
        plane: Mesh<PlaneGeometry, MeshBasicMaterial>, texture: DataTexture, data: Uint8Array,
        x: number, y: number, width: number, height: number,
    }[] = [];
    /** three.js Scene containing the image plane mesh. */
    scene: Scene | undefined = undefined;
    /** Orthographic camera whose frustum maps image-pixel bounds to the screen-pixel canvas. */
    camera: OrthographicCamera | undefined = undefined;
    /** three.js WebGLRenderer that draws the scene onto an HTML canvas element. */
    renderer: WebGLRenderer | undefined = undefined;
    /** The texture, the view and the size that are on the canvas, an empty text if it must be drawn again. */
    private drawnView: string = "";
    private readonly webGlStarter = new WebGlStarter(() => this.getMainWidget().forceUpdate({}));
    /** React ref to the container div where the three.js canvas is imperatively appended. */
    mountRef: React.RefObject<HTMLDivElement | null> | undefined = undefined;

    /** Why the last frame could not be shown, so that a stream of such frames writes one log message. */
    private _imageProblem: string = "";
    /** A failed texture upload must never look like valid black pixels. */
    private drawError = "";

    /** Toolbar and configuration page overlay (zoom-to-full, cursor readout, color-map UI, settings). */
    private _configPage: ImageConfigPage;
    /** Region-of-interest overlay system (drag, resize, PV read/write). */
    private _roi: ImageRoi;

    /** Where the mouse was at the last event while the image is panned. event.movementX is not used, in a
     *  zoomed window it is in screen pixels and not in the pixels of the plot. */
    private panCursor = { x: 0, y: 0 };

    /** Where the mouse is in the window, `undefined` outside of the image area. */
    private cursorPoint: [number, number] | undefined = undefined;

    /** Whether the image is live-updating (`true`) or frozen/paused (`false`). */
    playing: boolean = true;

    /** Raw pixels and format of the frame on the screen. The channel can already have another one: while the
     *  image is paused, or when the last frame could not be shown. */
    private shownFrame: { dimensions: type_Image_dimensions, dataRaw: ImageSample[] } | undefined = undefined;

    constructor(mainWidget: Image) {
        this._mainWidget = mainWidget;
        const style = this.getMainWidget().getStyle();
        this._imageInfo = { ...defaultImageInfo, ...calcPlotRegionSize(style.width, style.height) };
        this.applySettings();

        this._configPage = new ImageConfigPage(this);
        this._roi = new ImageRoi(this);
    }

    _Element = () => {

        // while operating, the rules of an Embedded Display can change the size of its content
        this.updatePlotRegionSize();
        // the axes and the color bar follow the sidebar
        if (g_widgets1.isEditing()) {
            this.applySettings();
        }

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    display: "inline-flex",
                    flexDirection: "column",
                    position: "relative",
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        width: `100%`,
                        flexGrow: 0,
                        flexShrink: 0,
                        flexFlow: "row",
                        justifyContent: "flex-start",
                        alignItems: "center",
                    }}
                >
                    <this._ElementYLabel />
                    <this._ElementYTicks />
                    <this._ElementImage />
                    <this._ElementColorMap />
                </div>
                <div
                    style={{
                        display: "inline-flex",
                        width: `100%`,
                        flexGrow: 0,
                        flexShrink: 0,
                        flexFlow: "row",
                        justifyContent: "flex-start",
                        alignItems: "flex-start",
                    }}
                >
                    <this._ElementBlankArea></this._ElementBlankArea>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "column",
                            width: this.getPlotWidth(),
                            flexShrink: 0,
                            justifyContent: "flex-start",
                            alignItems: "center",
                        }}
                    >
                        <this._ElementXTicks></this._ElementXTicks>
                        <this._ElementXLabel></this._ElementXLabel>
                    </div>
                </div>
                <this._configPage.ElementConfigBar />
                <this._configPage.ElementConfigPage />
            </div>
        )
    }

    _ElementBlankArea = () => {
        const width = yAxisLabelWidth + yAxisTickWidth;
        const height = xAxisLabelHeight + xAxisTickHeight;
        return (
            <div
                style={{
                    display: "inline-flex",
                    width: width,
                    height: height,
                }}
            >
            </div>
        )
    }

    _ElementImage = () => {
        const mountRef = React.useRef<HTMLDivElement>(null);
        this.mountRef = mountRef;

        // a layout effect, so that the picture and the axes change in the same screen update
        React.useLayoutEffect(this.drawImage);

        React.useEffect(() => {
            const mount = mountRef.current;
            // React listens to the wheel passively, then the page would scroll while the image is zoomed
            mount?.addEventListener("wheel", this.handleWheel, { passive: false });
            window.addEventListener("scroll", this.refreshReadout, true);
            // a zoomed window needs another resolution
            window.addEventListener("resize", this.drawImage);
            return () => {
                window.removeEventListener("resize", this.drawImage);
                window.removeEventListener("scroll", this.refreshReadout, true);
                mount?.removeEventListener("wheel", this.handleWheel);
                this.cancelPanImageEventListener();
                // do not touch the canvas if the plot has been mounted at another place in the meantime
                if (this.mountRef === mountRef) {
                    this.disposeGl();
                }
            };
        }, []);

        return (
            <div
                ref={mountRef}
                style={{
                    width: this.getPlotWidth(),
                    height: this.getPlotHeight(),
                    position: "relative",
                }}

                onMouseDown={(event) => {
                    if (event.button !== 0) {
                        return;
                    }
                    // Hide config page if it's open
                    if (this._configPage.showConfigPage) {
                        this._configPage.showConfigPage = false;
                        this.getMainWidget().forceUpdate({});
                    }
                    this.panCursor = { x: event.clientX, y: event.clientY };
                    window.addEventListener("mousemove", this.panImageEventListener);
                    window.addEventListener("mouseup", this.cancelPanImageEventListener);
                }}

                onMouseMove={(event) => {
                    this.handleMouseMoveOnImage(event.clientX, event.clientY);
                }}

                onMouseLeave={() => {
                    this.handleMouseLeaveImage();
                }}
            >
                {this.drawError === "" ? <this._roi.ElementRois /> :
                    <div role="alert" style={{ color: "red", whiteSpace: "normal" }}>{this.drawError}</div>}
            </div>
        );
    };

    _ElementColorMap = () => {
        const { zMin, zMax, colorMap } = this.getImageInfo();
        const gradientBarWidth = 15;
        const tickAreaWidth = colorbarWidth - gradientBarWidth;
        // larger numbers do not fit beside the bar
        const fontSize = Math.min(this.getMainWidget().getAllStyle().fontSize, 20);

        return (
            <div
                style={{
                    width: colorbarWidth,
                    height: this.getPlotHeight(),
                    display: "inline-flex",
                    flexDirection: "row",
                    flexShrink: 0,
                }}
            >
                {/* gradient bar */}
                <div
                    style={{
                        width: gradientBarWidth,
                        height: "100%",
                        background: colorMapGradient(colorMap),
                    }}
                />
                {/* Z-axis ticks */}
                <div
                    style={{
                        width: tickAreaWidth,
                        height: "100%",
                        position: "relative",
                        fontSize,
                    }}
                >
                    <ImageScale min={zMin} max={zMax} position={"right"}
                        length={this.getPlotHeight()} fontSize={fontSize} />
                </div>
            </div>
        );
    }

    _ElementXLabel = () => {

        const label = this.getMainWidget().expandText(this.getMainWidget().getText()["xLabel"]);

        return (
            <div
                style={{
                    // it can be wider than the picture, the widget clips it
                    flexShrink: 0,
                    whiteSpace: "nowrap",
                }}
            >
                {label}
            </div>
        );
    };

    _ElementXTicks = () => {

        const { left, right } = this.getViewAxes();

        return (
            <div
                style={{
                    position: "relative",
                    height: xAxisTickHeight,
                    width: this.getPlotWidth(),
                    display: "inline-flex",
                    flexGrow: 0,
                    flexShrink: 0,
                }}
            >
                <ImageScale min={left} max={right} position={"bottom"}
                    length={this.getPlotWidth()} fontSize={this.getMainWidget().getAllStyle().fontSize} />
            </div>
        )
    };

    _ElementYLabel = () => {

        const label = this.getMainWidget().expandText(this.getMainWidget().getText()["yLabel"]);

        return (
            <div
                style={{
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    width: yAxisLabelWidth,
                    height: this.getPlotHeight(),
                    flexShrink: 0,
                    overflow: "hidden",
                }}
            >
                <div
                    title={typeof label === "string" ? label : undefined}
                    style={{
                        writingMode: "vertical-rl",
                        transform: "rotate(180deg)",
                        maxHeight: "100%",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                    }}
                >
                    {label}
                </div>
            </div>
        );
    };

    _ElementYTicks = () => {

        const { top, bottom } = this.getViewAxes();

        return (
            <div
                style={{
                    position: "relative",
                    width: yAxisTickWidth,
                    height: this.getPlotHeight(),
                    display: "inline-flex",
                    flexGrow: 0,
                    flexShrink: 0,
                }}
            >
                <ImageScale min={bottom} max={top} position={"left"}
                    length={this.getPlotHeight()} fontSize={this.getMainWidget().getAllStyle().fontSize} />
            </div>
        )
    };

    // ------------------ draw --------------------

    /**
     * Draw the image in its present state. Runs after each render of the plot, and does nothing before the first image.
     *
     * ```
     * textureData (Uint8Array)        ← rewritten each frame
     *     │
     *     ▼
     * texture (DataTexture)           ← wraps textureData; re-uploaded via needsUpdate
     *     │
     *     ▼
     * MeshBasicMaterial ─┐
     *   (map = texture)  ├─► Mesh ──► Scene ──┐
     * PlaneGeometry ─────┘                    ├──► renderer.render(scene, camera) ──► canvas
     *                                 Camera ─┘
     * ```
     */
    drawImage = () => {
        const mount = this.mountRef?.current;
        if (!mount || this.textureData === undefined) {
            return;
        }
        if (this.getMainWidget().isOutOfSight() || this.getPlotWidth() <= 0 || this.getPlotHeight() <= 0) {
            // A hidden Group page must not keep a WebGL context at the expense of a visible image.
            this.disposeGl();
            return;
        }
        if (this.drawError !== "") {
            return;
        }
        if (this.renderer === undefined) {
            this.createRenderer();
        }
        // the canvas moves along if the plot is mounted at another place
        if (this.renderer && this.renderer.domElement.parentNode !== mount) {
            mount.appendChild(this.renderer.domElement);
            this.drawnView = "";
        }
        // the size of the image has changed, or this is the first image
        const newTexture = this.texture === undefined;
        if (newTexture) {
            try {
                this.createImagePlane();
            } catch (error) {
                if (!(error instanceof RangeError)) throw error;
                this.reportDrawError();
                return;
            }
        }
        this.updateCameraFrustum();
        if (this.renderer && this.scene && this.camera) {
            this.updateCanvasSize(this.renderer);
            const { left, right, bottom, top } = this.camera;
            const view = [
                this.texture?.id, this.texture?.version, left, right, bottom, top, this.getPlotWidth(), this.getPlotHeight(), window.devicePixelRatio,
            ].join(" ");
            // a paused image is the same after each new frame of the camera
            if (view !== this.drawnView) {
                if (newTexture) {
                    // Forget older errors: after a restart of the graphics driver the old texture cannot be deleted.
                    this.renderer.getContext().getError();
                }
                this.renderer.render(this.scene, this.camera);
                // A driver can refuse the allocation without throwing. Check only on creation, not per frame.
                if (newTexture) {
                    const gl = this.renderer.getContext();
                    if (gl.getError() !== gl.NO_ERROR && !gl.isContextLost()) {
                        this.reportDrawError();
                        return;
                    }
                }
                this.drawnView = view;
            }
        }
        this.refreshReadout();
    };

    private reportDrawError = () => {
        const { imageWidth, imageHeight } = this.getImageInfo();
        this.disposeGl();
        this.clearReadout();
        this.drawError = `Cannot display the ${imageWidth} × ${imageHeight} image on this graphics device`;
        Log.error(this.drawError);
        this.getMainWidget().forceUpdate({});
    };

    /** Either the image or its position in the window may have changed under the cursor. */
    private refreshReadout = () => {
        if (this.cursorPoint !== undefined) {
            this.handleMouseMoveOnImage(...this.cursorPoint);
        }
    };

    /** The canvas has the size of the image area and as many pixels as the screen. Both can change. */
    private updateCanvasSize = (renderer: WebGLRenderer) => {
        const { width, height } = renderer.getSize(new (lazyThree().Vector2)());
        if (renderer.getPixelRatio() !== window.devicePixelRatio) {
            renderer.setPixelRatio(window.devicePixelRatio);
        }
        if (width !== this.getPlotWidth() || height !== this.getPlotHeight()) {
            renderer.setSize(this.getPlotWidth(), this.getPlotHeight());
        }
    };

    /** Create the canvas with its WebGL context, and an empty scene. */
    private createRenderer = () => {
        const renderer = this.webGlStarter.create();
        if (renderer === undefined) {
            return;
        }
        const three = lazyThree();

        this.scene = new three.Scene();

        // updateCameraFrustum() sets the visible region
        this.camera = new three.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
        this.camera.position.z = 5;
        this.camera.lookAt(0, 0, 0);

        this.renderer = renderer;
        const canvas = renderer.domElement;
        // Ensure the canvas sits below the ROI overlay (z-index: 0 < 1)
        canvas.style.position = "relative";
        canvas.style.zIndex = "0";
        // the graphics driver was restarted: the canvas comes back empty, and the camera may not send another image
        canvas.addEventListener("webglcontextrestored", () => {
            this.drawnView = "";
            this.drawImage();
        });
    };

    /** Keep the full resolution for zooming, including on a detector wider than the largest texture. */
    private createImagePlane = () => {
        if (!this.renderer || !this.scene || !this.textureData || !this.textureDimensions) {
            return;
        }
        const limit = this.renderer.capabilities.maxTextureSize;
        if (!(limit > 0)) {
            if (!this.renderer.getContext().isContextLost()) {
                this.reportDrawError();
            }
            return;
        }
        const three = lazyThree();
        const { imageWidth, imageHeight, xBinning, yBinning } = this.textureDimensions;

        for (let y = 0; y < imageHeight; y += limit) {
            const height = Math.min(imageHeight - y, limit);
            for (let x = 0; x < imageWidth; x += limit) {
                const width = Math.min(imageWidth - x, limit);
                // Full rows, including the usual single texture, can share the RGBA buffer.
                const data = width === imageWidth
                    ? this.textureData.subarray(y * width * 4, (y + height) * width * 4)
                    : new Uint8Array(width * height * 4);
                const texture = new three.DataTexture(data, width, height, three.RGBAFormat, three.UnsignedByteType);
                texture.colorSpace = three.SRGBColorSpace;
                texture.flipY = true;
                texture.generateMipmaps = false;
                texture.minFilter = three.NearestFilter;
                texture.magFilter = three.NearestFilter;

                const geometry = new three.PlaneGeometry(width * xBinning, height * yBinning);
                const material = new three.MeshBasicMaterial({ map: texture, color: 0xffffff });
                material.transparent = true;
                material.premultipliedAlpha = true;
                const plane = new three.Mesh(geometry, material);
                // Image row zero is at the top. The center of the full frame stays at the origin.
                plane.position.x = (x + (width - imageWidth) / 2) * xBinning;
                plane.position.y = ((imageHeight - height) / 2 - y) * yBinning;
                this.scene.add(plane);
                this.tiles.push({ plane, texture, data, x, y, width, height });
            }
        }
        this.texture = this.tiles[0].texture;
        this.updateTextures();
    };

    private updateTextures = () => {
        if (!this.textureData || !this.textureDimensions) {
            return;
        }
        const { imageWidth } = this.textureDimensions;
        for (const { texture, data, x, y, width, height } of this.tiles) {
            if (width < imageWidth) {
                // Pack the columns of this tile into consecutive rows for three.js.
                for (let row = 0; row < height; row++) {
                    const start = ((y + row) * imageWidth + x) * 4;
                    data.set(this.textureData.subarray(start, start + width * 4), row * width * 4);
                }
            }
            texture.needsUpdate = true;
        }
    };

    /**
     * Fit the frustum (field of view) of the camera to the visible range.
     * The center of the image is at the origin of the scene.
     */
    private updateCameraFrustum = () => {
        if (this.camera === undefined || this.textureDimensions === undefined) {
            return;
        }
        const { imageWidth, imageHeight, xBinning, yBinning } = this.textureDimensions;
        const fullWidth = imageWidth * xBinning;
        const fullHeight = imageHeight * yBinning;
        const frame = this.getFrameAxes();
        const view = this.getViewAxes();
        // Array row zero stays at the top of the texture. Reversing the labels
        // changes the coordinates of that row, never the order of the samples.
        const sceneX = (x: number) => (axisFraction(x, frame.left, frame.right) - 0.5) * fullWidth;
        const sceneY = (y: number) => (0.5 - axisFraction(y, frame.top, frame.bottom)) * fullHeight;
        this.camera.left = sceneX(view.left);
        this.camera.right = sceneX(view.right);
        this.camera.bottom = sceneY(view.bottom);
        this.camera.top = sceneY(view.top);
        this.camera.updateProjectionMatrix();
    };

    private disposeImagePlane = () => {
        for (const { plane, texture } of this.tiles) {
            this.scene?.remove(plane);
            plane.geometry.dispose();
            plane.material.dispose();
            texture.dispose();
        }
        this.tiles = [];
        this.texture = undefined;
        this.drawnView = "";
    };

    /** Release everything on the GPU. The pixels are kept, so the image can be drawn again. */
    private disposeGl = () => {
        this.drawError = "";
        this.webGlStarter.stop();
        this.disposeImagePlane();
        if (this.renderer !== undefined) {
            this.renderer.domElement.remove();
            this.renderer.dispose();
            // the browser allows only a few WebGL contexts per page, do not wait for the garbage collection
            this.renderer.forceContextLoss();
        }
        this.renderer = undefined;
        this.scene = undefined;
        this.camera = undefined;
    };

    /**
     * Forget the image, also a paused one. Call this when the display switches between editing and operating mode.
     */
    resetScene = () => {
        this.disposeGl();
        this.textureData = undefined;
        this.textureDimensions = undefined;
        this.shownFrame = undefined;
        this.playing = true;
        this._configPage.showConfigPage = false;
        this._imageProblem = "";
        this.mountRef = undefined;
        this.handleMouseLeaveImage();
    };

    // ------------------ coordinates --------------------

    /** Whether the axes have the limits of the settings. Limits that are equal count as no limits. */
    private hasFixedAxes = (): boolean => {
        const { axisMode, xMin, xMax, yMin, yMax } = this.getMainWidget().getText();
        return axisMode === "fixed" && xMin !== xMax && yMin !== yMax;
    };

    /** Axis coordinates of the four edges of the entire frame. */
    getFrameAxes = () => {
        const { axisMode, xMin, xMax, yMin, yMax } = this.getMainWidget().getText();
        if (this.hasFixedAxes()) {
            return { left: xMin, right: xMax, top: yMax, bottom: yMin };
        }
        const { imageWidth, imageHeight, xBinning, yBinning, ...info } = this.getImageInfo();
        // The saved pixel window counts from the first column and row of the array, wherever this is on the detector.
        const { xOffset, yOffset, xReverse, yReverse } = axisMode === "pv" ? info : { xOffset: 0, yOffset: 0, xReverse: false, yReverse: false };
        const xEnd = xOffset + imageWidth * xBinning;
        const yEnd = yOffset + imageHeight * yBinning;
        return {
            left: xReverse ? xEnd : xOffset, right: xReverse ? xOffset : xEnd,
            top: yReverse ? yEnd : yOffset, bottom: yReverse ? yOffset : yEnd,
        };
    };

    /** A calibrated axis may represent one sample by a fraction of an axis unit.
     * Keep those fractions in the readout and in the region instead of rounding a small range to zero. */
    getAxisSteps = () => {
        const { left, right, top, bottom } = this.getFrameAxes();
        const { imageWidth, imageHeight } = this.getImageInfo();
        return {
            x: Math.min(1, Math.abs(right - left) / imageWidth),
            y: Math.min(1, Math.abs(bottom - top) / imageHeight),
        };
    };

    /** Pan and zoom change the visible interval but preserve the direction of each axis. */
    getViewAxes = () => {
        const { left, right, top, bottom } = this.getFrameAxes();
        const { xMin, xMax, yMin, yMax } = this.getShownRange();
        return {
            left: left < right ? xMin : xMax, right: left < right ? xMax : xMin,
            top: top < bottom ? yMin : yMax, bottom: top < bottom ? yMax : yMin,
        };
    };

    /** Numeric bounds of the visible interval, in ascending order. */
    getShownRange = () => {
        const { imageShownXmin, imageShownXmax, imageShownYmin, imageShownYmax } = this.getImageInfo();
        return {
            xMin: Math.min(imageShownXmin, imageShownXmax),
            xMax: Math.max(imageShownXmin, imageShownXmax),
            yMin: Math.min(imageShownYmin, imageShownYmax),
            yMax: Math.max(imageShownYmin, imageShownYmax),
        };
    };

    private showRange = (xMin: number, xMax: number, yMin: number, yMax: number) => {
        // zoomed so far in or out that the numbers have no more digits for the range
        if (!(xMax > xMin && yMax > yMin && [xMin, xMax, yMin, yMax].every(Number.isFinite))) {
            return;
        }
        const { left, right, top, bottom } = this.getFrameAxes();
        if ((!Number.isFinite(xMax - xMin) && Number.isFinite(right - left))
            || (!Number.isFinite(yMax - yMin) && Number.isFinite(bottom - top))) {
            return;
        }
        this.setImageInfo({
            ...this.getImageInfo(),
            imageShownXmin: xMin,
            imageShownXmax: xMax,
            imageShownYmin: yMin,
            imageShownYmax: yMax,
        });
        this.getMainWidget().forceUpdate({});
    };

    /** Axis coordinates at a point of the window, `undefined` as long as there is no image. */
    private clientToImage = (clientX: number, clientY: number) => {
        const mount = this.mountRef?.current;
        if (!mount || this.renderer === undefined) {
            return undefined;
        }
        const [width, height] = [this.getPlotWidth(), this.getPlotHeight()];
        const [x, y] = calcMousePosition({ clientX, clientY }, mount, width, height, this.getMainWidget().getStyle().transform);
        const { left, right, top, bottom } = this.getViewAxes();
        const fx = x / width, fy = y / height;
        return { fx, fy, x: axisValue(fx, left, right), y: axisValue(fy, top, bottom) };
    };

    // ------------------ cursor readout --------------------

    /**
     * Show the image coordinates and the raw value (z) of the pixel below the mouse in the
     * config bar. The readout is cleared outside of the image.
     */
    handleMouseMoveOnImage = (clientX: number, clientY: number) => {
        this.cursorPoint = [clientX, clientY];
        const point = this.clientToImage(clientX, clientY);
        if (point === undefined) {
            return;
        }
        const { imageWidth, imageHeight } = this.getImageInfo();
        const { left, right, top, bottom } = this.getFrameAxes();
        // Locate the sample independently of the rounded coordinate shown to the user. This also avoids
        // losing the smaller digits of the pixel position on a calibrated axis with a large offset.
        const view = this.getViewAxes();
        const column = Math.floor(snapToInteger(imageWidth * axisValue(point.fx,
            axisFraction(view.left, left, right), axisFraction(view.right, left, right))));
        const row = Math.floor(snapToInteger(imageHeight * axisValue(point.fy,
            axisFraction(view.top, top, bottom), axisFraction(view.bottom, top, bottom))));
        if (!(point.fx >= 0 && point.fx < 1 && point.fy >= 0 && point.fy < 1
            && column >= 0 && column < imageWidth && row >= 0 && row < imageHeight)) {
            this.clearReadout();
            return;
        }
        const x = cursorCoordinate(point.x, left, right, imageWidth);
        const y = cursorCoordinate(point.y, top, bottom, imageHeight);
        this.getConfigPage().setXyzCursorValues([x, y, this.readPixel(column, row)]);
    };

    /** Raw value of a pixel: a number, or "r,g,b" for a color image. */
    readPixel = (column: number, row: number): number | string => {
        const noValue = "–";
        if (this.shownFrame === undefined) {
            return noValue;
        }
        const { dataRaw, dimensions: { colorMode, imageWidth, imageHeight } } = this.shownFrame;
        if (colorMode === NDArray_ColorMode.mono) {
            const value = dataRaw[row * imageWidth + column];
            return typeof value === "boolean" ? String(value) : value ?? noValue;
        }
        const { rowStep, columnStep, colorStep } = rgbLayout(colorMode, imageWidth, imageHeight);
        const red = row * rowStep + column * columnStep;
        if (red + 2 * colorStep >= dataRaw.length) {
            return noValue;
        }
        return `${dataRaw[red]},${dataRaw[red + colorStep]},${dataRaw[red + 2 * colorStep]}`;
    };

    handleMouseLeaveImage = () => {
        this.cursorPoint = undefined;
        this.clearReadout();
    };

    private clearReadout = () => {
        this.getConfigPage().setXyzCursorValues(undefined);
    };

    // ------------------ pan and zoom image --------------------

    /**
     * Pan the image by (dx, dy) screen pixels.
     */
    panImage = (dx: number, dy: number) => {
        const plotWidth = this.getPlotWidth();
        const plotHeight = this.getPlotHeight();
        if (this.renderer === undefined || plotWidth === 0 || plotHeight === 0) {
            return;
        }
        const { xMin, xMax, yMin, yMax } = this.getShownRange();
        const { left, right, top, bottom } = this.getViewAxes();
        const panX = dx / plotWidth * (right / 2 - left / 2) * 2;
        const panY = dy / plotHeight * (bottom / 2 - top / 2) * 2;
        this.showRange(xMin - panX, xMax - panX, yMin - panY, yMax - panY);
    };

    panImageEventListener = (e: MouseEvent) => {
        if (e.buttons === 0) {
            // the window did not notice that the button was released
            this.cancelPanImageEventListener();
            return;
        }
        const { x, y } = this.panCursor;
        this.panCursor = { x: e.clientX, y: e.clientY };
        this.panImage(...undoRotationOfMovement(e.clientX - x, e.clientY - y, this.getMainWidget().getStyle().transform));
    };

    cancelPanImageEventListener = () => {
        window.removeEventListener("mousemove", this.panImageEventListener);
        window.removeEventListener("mouseup", this.cancelPanImageEventListener);
    };

    handleWheel = (event: WheelEvent) => {
        // two fingers on a trackpad never move exactly sideways
        if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
            return;
        }
        const center = this.clientToImage(event.clientX, event.clientY);
        if (center === undefined) {
            return;
        }
        event.preventDefault();
        this.zoomImage(event.deltaY < 0 ? 1.1 : 1 / 1.1, center.x, center.y);
    };

    /**
     * Zoom the image around a point that stays fixed on the screen.
     *
     * @param zoomFactor >1 zooms in, <1 zooms out
     * @param centerX    X of the fixed point, in axis units
     * @param centerY    Y of the fixed point, in axis units
     */
    zoomImage = (zoomFactor: number, centerX: number, centerY: number) => {
        const { xMin, xMax, yMin, yMax } = this.getShownRange();
        this.showRange(
            axisValue(1 / zoomFactor, centerX, xMin),
            axisValue(1 / zoomFactor, centerX, xMax),
            axisValue(1 / zoomFactor, centerY, yMin),
            axisValue(1 / zoomFactor, centerY, yMax),
        );
    };

    // --------------- image data -------------------

    /**
     * Get 1-D waveform data of the last frame in the channel
     */
    getImageValue = (): ImageSample[] | undefined => {
        // a union: {index: number, value: number[]}
        return g_widgets1.getChannelsManager().getPvaFieldData(this.getMainWidget().getChannelNames()[0], "value")?.["value"];
    }

    /**
     * Process incoming PVA image data and populate `this.textureData` for three.js rendering.
     *
     * This method is called each time new image data arrives from the channel. It:
     * 1. Reads the image dimensions and the raw pixel array from the channel.
     * 2. Validates the data size against the image dimensions and color mode. A frame that
     *    cannot be shown is ignored, the previous one stays on the screen.
     *
     * mapShownFrame() then:
     * 3. Normalizes pixel values to 0–255 using the Z-range (`zMin`/`zMax`, or auto-computed
     *    from data when `autoZ` is true, for RGB images it is then 0 to 255).
     * 4. Applies the selected color map (for mono mode) or direct RGB mapping (for RGB modes),
     *    and writes the result into `this.textureData` as 8-bit RGBA (4 bytes per pixel).
     *
     * Supported color modes (from NTNDArray `ColorMode` attribute):
     * - **mono**: single-channel data, color-mapped via the selected color map
     * - **rgb1**: interleaved `[R,G,B, R,G,B, ...]` — dimension order `[3, width, height]`
     * - **rgb2**: planar per row `[RRR...GGG...BBB...]` per row — dimension order `[width, 3, height]`
     * - **rgb3**: fully planar `[all R, all G, all B]` — dimension order `[width, height, 3]`
     */
    mapDbrDataWitNewData = () => {
        const dimensions = this.extractImageInfo();
        const dataRaw = this.getImageValue();
        let problem = this.findImageProblem(dimensions, dataRaw);
        if (problem === "" && dimensions) {
            try {
                this.prepareTextureData(dimensions);
            } catch (error) {
                if (!(error instanceof RangeError)) throw error;
                problem = "Not enough memory for the image pixel buffer";
            }
        }
        if (problem !== this._imageProblem) {
            this._imageProblem = problem;
            if (problem !== "") {
                Log.error(problem);
            }
        }
        if (problem !== "" || dimensions === undefined || dataRaw === undefined) {
            return;
        }
        // an update without pixels, for example of the alarm, leaves the array of the last frame in the channel
        if (dataRaw === this.shownFrame?.dataRaw && JSON.stringify(dimensions) === JSON.stringify(this.shownFrame.dimensions)) {
            return;
        }
        const previousAxes = this.getFrameAxes();
        this.shownFrame = { dimensions, dataRaw };
        this.mapShownFrame();
        // A change of color layout or binning alone does not change the view.
        const { left, right, top, bottom } = this.getFrameAxes();
        const extentChanged = left !== previousAxes.left || right !== previousAxes.right
            || top !== previousAxes.top || bottom !== previousAxes.bottom;
        const { axisMode, xMin, xMax, yMin, yMax } = this.getMainWidget().getText();
        if (extentChanged && (axisMode === "pv" || xMin === xMax || yMin === yMax)) {
            this.resetAxes();
        }
    };

    /** Calculate the picture of the present frame with the present color map and Z-range. */
    private mapShownFrame = () => {
        if (this.shownFrame === undefined) {
            return;
        }
        const { dimensions, dataRaw } = this.shownFrame;
        const { zMin, zMax, autoZ } = this.getImageInfo();
        const size = dimensions.imageWidth * dimensions.imageHeight;
        let zRange: [ImageLimit, ImageLimit] = [zMin, zMax];
        if (autoZ === true) {
            // the colors of an RGB image are shown as they are
            zRange = dimensions.colorMode === NDArray_ColorMode.mono ? imageLimits(dataRaw, size) ?? zRange : [0, 255];
        }
        this.setImageInfo({ ...this.getImageInfo(), ...dimensions, zMin: zRange[0], zMax: zRange[1] });

        this.generateTextureData(dataRaw);
    };

    /** Why this frame cannot be shown, an empty text if it can. */
    private findImageProblem = (dimensions: type_Image_dimensions | undefined, dataRaw: ImageSample[] | undefined): string => {
        if (dimensions === undefined) {
            return "Image data should have at least two dimensions, a color image three with one of size 3";
        }
        const codec = g_widgets1.getChannelsManager().getPvaFieldData(this.getMainWidget().getChannelNames()[0], "codec")?.["name"];
        if (typeof codec === "string" && codec.trim() !== "") {
            return `Image data is compressed (${codec}), we only support uncompressed data in Image widget`;
        }
        const { colorMode, imageWidth, imageHeight } = dimensions;
        if (colorMode !== NDArray_ColorMode.mono && colorMode !== NDArray_ColorMode.rgb1 && colorMode !== NDArray_ColorMode.rgb2 && colorMode !== NDArray_ColorMode.rgb3) {
            return "We only support MONO, RGB1, RGB2, and RGB3 format data in Image widget";
        }
        if (!(Number.isSafeInteger(imageWidth) && Number.isSafeInteger(imageHeight) && imageWidth > 0 && imageHeight > 0)) {
            return "Image dimensions must be positive integers";
        }
        const size = imageWidth * imageHeight;
        if (!Array.isArray(dataRaw)) {
            return "Image data should be an array";
        }
        if (dataRaw.length < (colorMode === NDArray_ColorMode.mono ? size : 3 * size)) {
            return "Image size smaller than dimension";
        }
        return "";
    };

    /** Allocate a new pixel buffer if the size or the binning of the image has changed. */
    private prepareTextureData = (dimensions: type_Image_dimensions) => {
        const { imageWidth, imageHeight, xBinning, yBinning } = dimensions;
        const current = this.textureDimensions;
        if (
            this.textureData === undefined
            || current?.imageWidth !== imageWidth
            || current.imageHeight !== imageHeight
            || current.xBinning !== xBinning
            || current.yBinning !== yBinning
        ) {
            // we always plot 8-bit RGBA
            this.textureData = new Uint8Array(imageWidth * imageHeight * 4);
            this.textureDimensions = dimensions;
            this.drawError = "";
            this.disposeImagePlane();
        }
    };

    /**
     * Full refresh of the displayed image.
     *
     * Invoked when the view is changed, not when the EPICS data is updated
     *
     * 1. `mapShownFrame()` — update `imageInfo` (dimensions, Z-range) and rewrite `textureData`
     *    from the frame that is on the screen.
     * 2. `forceUpdate()` — trigger a React re-render. It draws the image, the axes, and the
     *    toolbar readouts in the new state.
     */
    updateImageView = () => {
        this.mapShownFrame();
        this.getMainWidget().forceUpdate({});
    };

    /** Whether the last frame could not be shown, so that the picture on the screen is an older one. */
    isShowingOldFrame = () => {
        return this.hasImage() && this._imageProblem !== "";
    };

    /** Whether there is a picture to show. */
    hasImage = () => {
        return this.textureData !== undefined;
    };

    /**
     * Write normalized RGBA pixel data into `this.textureData`, and mark the texture for upload to the GPU.
     *
     * For mono images the raw value is normalized to 0–255 and looked up in the color map.
     * For RGB modes the three channels are normalized directly.
     * The output is always 8-bit RGBA (4 bytes per pixel).
     */
    private generateTextureData = (dataRaw: ImageSample[]) => {
        if (this.textureData === undefined) {
            return;
        }
        const { colorMode, imageWidth, imageHeight, zMin, zMax, colorMap } = this.getImageInfo();
        const toLevel = imageLevel(zMin, zMax);

        if (colorMode === NDArray_ColorMode.mono) {
            const colors = colorMapTable(colorMap);
            const pixels = new Uint32Array(this.textureData.buffer);
            for (let ii = 0; ii < pixels.length; ii++) {
                pixels[ii] = colors[toLevel(dataRaw[ii])];
            }
        } else {
            const bytes = this.textureData;
            const { rowStep, columnStep, colorStep } = rgbLayout(colorMode, imageWidth, imageHeight);
            let idx = 0;
            for (let row = 0; row < imageHeight; row++) {
                let red = row * rowStep;
                for (let column = 0; column < imageWidth; column++) {
                    bytes[idx] = toLevel(dataRaw[red]);
                    bytes[idx + 1] = toLevel(dataRaw[red + colorStep]);
                    bytes[idx + 2] = toLevel(dataRaw[red + 2 * colorStep]);
                    bytes[idx + 3] = 255; // opaque
                    idx += 4;
                    red += columnStep;
                }
            }
        }

        this.updateTextures();
    };

    // ---------------------- image info ---------------------

    /**
     * Read the size, the color mode and the binning of the present image from the PVA data.
     *
     * @returns `undefined` if the channel has no value, or a value without the dimensions of an image
     */
    extractImageInfo = (): type_Image_dimensions | undefined => {
        const pvaData = g_widgets1.getChannelsManager().getPvaFieldData(this.getMainWidget().getChannelNames()[0]);
        const dimension = pvaData?.["dimension"];
        if (!Array.isArray(dimension)) {
            return undefined;
        }

        // the dimension of the 3 colors comes first, second or last
        const colorMode = this.extractColorMode(pvaData["attribute"]);
        const isRgb = colorMode === NDArray_ColorMode.rgb1 || colorMode === NDArray_ColorMode.rgb2 || colorMode === NDArray_ColorMode.rgb3;
        const xDimension = dimension[colorMode === NDArray_ColorMode.rgb1 ? 1 : 0];
        const yDimension = dimension[colorMode === NDArray_ColorMode.rgb1 || colorMode === NDArray_ColorMode.rgb2 ? 2 : 1];
        const colorDimension = dimension[colorMode === NDArray_ColorMode.rgb1 ? 0 : colorMode === NDArray_ColorMode.rgb2 ? 1 : 2];
        if (isRgb && colorDimension?.["size"] !== 3) {
            return undefined;
        }
        if (typeof xDimension?.["size"] !== "number" || typeof yDimension?.["size"] !== "number") {
            return undefined;
        }
        // some servers leave the binning at 0
        const xBinning = xDimension["binning"] > 0 ? xDimension["binning"] : 1;
        const yBinning = yDimension["binning"] > 0 ? yDimension["binning"] : 1;
        return {
            imageWidth: xDimension.size, imageHeight: yDimension.size, colorMode, xBinning, yBinning,
            xOffset: Number.isFinite(xDimension.offset) ? xDimension.offset : 0,
            yOffset: Number.isFinite(yDimension.offset) ? yDimension.offset : 0,
            xReverse: xDimension.reverse === true || xDimension.reverse === 1,
            yReverse: yDimension.reverse === true || yDimension.reverse === 1,
        };
    };

    /**
     * The NTNDArray attributes are a list of names and values in any order. Without a color mode the image is mono.
     * A number that is not a color mode is returned, too: such an image must not look like a mono one.
     */
    private extractColorMode = (attributes: unknown): NDArray_ColorMode => {
        if (Array.isArray(attributes)) {
            for (const attribute of attributes) {
                if (`${attribute?.["name"]}`.toLowerCase() === "colormode") {
                    // some servers send all attributes as text
                    const mode = attribute["value"]?.["value"];
                    if (mode === undefined || mode === null || `${mode}`.trim() === "") {
                        // it does not tell anything
                        continue;
                    }
                    if (typeof mode === "string") {
                        switch (mode.trim().toLowerCase()) {
                            case "mono": return NDArray_ColorMode.mono;
                            case "rgb1": return NDArray_ColorMode.rgb1;
                            case "rgb2": return NDArray_ColorMode.rgb2;
                            case "rgb3": return NDArray_ColorMode.rgb3;
                        }
                    }
                    // An unsupported attribute is different from an absent one. Let findImageProblem reject it.
                    return typeof mode === "number" || typeof mode === "string" ? Number(mode) : NaN;
                }
            }
        }
        return NDArray_ColorMode.mono;
    };

    resetAxes = () => {
        const text = this.getMainWidget().getText();
        const { left, right, top, bottom } = this.getFrameAxes();
        const full = text.axisMode === "pv" || text.axisMode === "fixed";
        // A saved pixel window with equal limits cannot be drawn. Fit that axis to the detector.
        const fullX = full || text.xMin === text.xMax;
        const fullY = full || text.yMin === text.yMax;
        this.setImageInfo({
            ...this.getImageInfo(),
            imageShownXmin: fullX ? Math.min(left, right) : text.xMin,
            imageShownXmax: fullX ? Math.max(left, right) : text.xMax,
            imageShownYmin: fullY ? Math.min(top, bottom) : text.yMin,
            imageShownYmax: fullY ? Math.max(top, bottom) : text.yMax,
        });
    };

    /** Show the range and use the colors configured for the widget. */
    applySettings = () => {
        const text = this.getMainWidget().getText();
        this.resetAxes();
        this.setImageInfo({
            ...this.getImageInfo(),
            zMin: text["zMin"],
            zMax: text["zMax"],
            autoZ: text["autoZ"],
            colorMap: text["colorMap"] ?? "gray",
        });
    };

    private updatePlotRegionSize = () => {
        const { width, height } = this.getMainWidget().getStyle();
        this.setImageInfo({ ...this.getImageInfo(), ...calcPlotRegionSize(width, height) });
    };

    // ------------------ getters --------------------

    /**
     * Get the image area (plot) width in screen (CSS) pixels.
     */
    getPlotWidth = () => {
        return this._imageInfo.plotRegionWidth;
    }

    /**
     * Get the image area (plot) height in screen (CSS) pixels.
     */
    getPlotHeight = () => {
        return this._imageInfo.plotRegionHeight;
    }

    getImageInfo = () => {
        return this._imageInfo;
    }

    setImageInfo = (newInfo: type_Image_info) => {
        this._imageInfo = newInfo;
    }

    getMainWidget = () => {
        return this._mainWidget;
    }

    getConfigPage = () => {
        return this._configPage;
    }

    getRoi = () => {
        return this._roi;
    }

    getElement = () => {
        return <this._Element></this._Element>
    }
}
