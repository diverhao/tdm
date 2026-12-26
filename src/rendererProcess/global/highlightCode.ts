import { getBasePath } from "./GlobalVariables";

const SCRIPT_ID = "prism-script";

/**
 * Colour the `<code>` elements that are on the page. Prism is added to the page the first time,
 * and then colours the page itself as soon as it is loaded.
 */
export const highlightCode = (): void => {
    const prism = (window as { Prism?: { highlightAll: () => void } }).Prism;
    if (prism !== undefined) {
        prism.highlightAll();
        return;
    }
    if (document.getElementById(SCRIPT_ID) !== null) {
        return;
    }
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = `${getBasePath()}/webpack/resources/css/prism.css`;
    document.head.appendChild(css);
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = `${getBasePath()}/webpack/resources/js/prism.js`;
    document.head.appendChild(script);
};
