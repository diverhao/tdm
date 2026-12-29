/**
 * Large libraries that most displays never use. <br>
 *
 * They stay in the page's script, but each one is run only when it is asked for the first time.
 * Otherwise every new window would spend more time on them than on drawing its display. <br>
 *
 * Every use must go through these functions. One static import of such a library anywhere in the
 * renderer puts it back into the start of all windows. Types may be imported with `import type`.
 */
export const lazyMathjs = () => require("./mathjs") as typeof import("./mathjs");
export const lazyIntegerMath = () => require("./integerMath") as typeof import("./integerMath");
export const lazyKatex = () => require("./katex") as typeof import("./katex");
export const lazyThree = () => require("./three") as typeof import("./three");
export const lazyVisNetwork = () => require("./visNetwork") as typeof import("./visNetwork");
export const lazyPegjs = () => require("./pegjs") as typeof import("./pegjs");
export const lazyAcorn = () => require("./acorn") as typeof import("./acorn");
export const lazyHls = () => require("./hls") as typeof import("./hls");
export const lazyXterm = () => require("./xterm") as typeof import("./xterm");
export const lazyCodeMirror = () => require("./codeMirror") as typeof import("./codeMirror");
export const lazyDomToImage = () => require("./domToImage") as typeof import("./domToImage");

/**
 * The hidden preloaded window has time before a display is put into it. It runs the libraries for formulas, rules, plots
 * and LaTeX, one at a time, so that a display that needs them does not wait for them.
 */
export const loadLibrariesWhenIdle = () => {
    const libraries = [lazyMathjs, lazyThree, lazyKatex];
    const loadNext = () => {
        if (libraries.shift()?.() !== undefined) requestIdleCallback(loadNext);
    };
    requestIdleCallback(loadNext);
};
