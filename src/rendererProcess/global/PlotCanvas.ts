import * as React from "react";
import type { BufferGeometry, Material, Object3D, OrthographicCamera, WebGLRenderer } from "three";
import { lazyThree } from "../lazy/lazyLibraries";
import { WebGlStarter } from "./WebGlStarter";

type type_curve = Object3D & { geometry: BufferGeometry; material: Material };

/** The color fields for the material of a curve. A color of three.js has no transparency, the material has it. */
export const createCurveColor = (color: string) => {
    const [, rgb, alpha] = /^rgba\((.*),([^,]*)\)$/.exec(color.trim()) ?? [];
    const opacity = alpha === undefined || Number.isNaN(parseFloat(alpha)) ? 1 : parseFloat(alpha);
    // three.js knows only whole numbers, with others the curve would be white
    const wholeRgb = rgb?.replace(/[\d.]+(e[+-]?\d+)?/g, (part) => `${Math.round(Number(part))}`);
    return { color: new (lazyThree().Color)(wholeRgb === undefined ? color : `rgb(${wholeRgb})`), opacity, transparent: opacity < 1 };
};

/** The canvas on which a Data Viewer or an XY Plot draws its curves with WebGL. */
export class PlotCanvas {
    /**
     * Each plot keeps one renderer. A page gets only about 16 WebGL contexts: when there are more, the
     * browser takes away the oldest one, and the plot that it belongs to goes blank.
     */
    private readonly _renderer: WebGLRenderer;
    private readonly _camera: OrthographicCamera;
    private _width: number = 0;
    private _height: number = 0;
    // on the screen now
    private _curves: type_curve[] = [];

    /**
     * @param redraw draw the plot again, for the case that the browser took the WebGL context away and gives it back
     */
    constructor(parent: HTMLDivElement, renderer: WebGLRenderer, redraw: () => void) {
        const three = lazyThree();
        this._camera = new three.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
        this._camera.position.z = 1;
        this._renderer = renderer;
        this._renderer.domElement.addEventListener("webglcontextrestored", () => {
            // it comes back empty, the buffers of the old curves are gone
            this._curves = [];
            redraw();
        });
        parent.appendChild(this._renderer.domElement);
    }

    /** The window can be zoomed, or move to a screen with another resolution. The curves are blurred then until they are drawn again. */
    hasOtherResolution = () => {
        return this._renderer.getPixelRatio() !== window.devicePixelRatio;
    };

    draw = (curves: type_curve[], width: number, height: number) => {
        if (this.hasOtherResolution()) {
            this._renderer.setPixelRatio(window.devicePixelRatio);
        }
        if (this._width !== width || this._height !== height) {
            this._renderer.setSize(width, height);
            this._width = width;
            this._height = height;
        }

        const scene = new (lazyThree().Scene)();
        curves.forEach(curve => scene.add(curve));
        this._renderer.render(scene, this._camera);

        // After the new curves are drawn: their shader programs are the same, and a program stays only as long as
        // a material uses it. Otherwise it is compiled again for each redraw.
        this.disposeCurves();
        this._curves = curves;
    };

    release = () => {
        this.disposeCurves();
        this._renderer.dispose();
        // without this the context lives until the garbage collector finds it
        this._renderer.forceContextLoss();
        this._renderer.domElement.remove();
    };

    /** The renderer keeps the buffers of each curve until dispose(). */
    private disposeCurves = () => {
        for (const curve of this._curves) {
            curve.geometry.dispose();
            curve.material.dispose();
        }
    };
}

/**
 * Draws the curves of a plot after each render, and releases the canvas when the plot is unmounted.
 *
 * @param createCurves the curves of all traces, without those that have nothing to show
 * @returns ref for the element that holds the canvas
 */
export const usePlotCanvas = (
    plot: { getPlotWidth: () => number, getPlotHeight: () => number },
    createCurves: () => type_curve[],
    redraw: () => void,
): React.RefObject<HTMLDivElement | null> => {
    const mountRef = React.useRef<HTMLDivElement>(null);
    const canvasRef = React.useRef<PlotCanvas | undefined>(undefined);
    const starterRef = React.useRef<WebGlStarter | undefined>(undefined);

    React.useEffect(() => {
        const handleResize = () => {
            if (canvasRef.current?.hasOtherResolution()) {
                redraw();
            }
        };
        window.addEventListener("resize", handleResize);
        return () => {
            window.removeEventListener("resize", handleResize);
            canvasRef.current?.release();
            canvasRef.current = undefined;
            starterRef.current?.stop();
        };
    }, []);

    React.useEffect(() => {
        // a small widget can have no space for the plot, another one may need the WebGL context
        if (plot.getPlotWidth() <= 0 || plot.getPlotHeight() <= 0) {
            canvasRef.current?.release();
            canvasRef.current = undefined;
            return;
        }
        const curves = createCurves();
        if (canvasRef.current === undefined) {
            // creating a WebGL context takes several milliseconds, wait until there is something to draw
            if (curves.length === 0 || mountRef.current === null) {
                return;
            }
            starterRef.current ??= new WebGlStarter(redraw);
            const renderer = starterRef.current.create();
            if (renderer === undefined) {
                return;
            }
            canvasRef.current = new PlotCanvas(mountRef.current, renderer, redraw);
        }
        canvasRef.current.draw(curves, plot.getPlotWidth(), plot.getPlotHeight());
    });

    return mountRef;
};
