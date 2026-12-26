type type_windowFrame = { width: number, height: number };

/** The page knows both sizes of its window again at the latest after this time [ms], also when it is busy with a large display. */
const resizeTime = 3000;

let frame: type_windowFrame = { width: 0, height: 0 };
let lastTime = -Infinity;

/**
 * The size of the title bar and the borders around the page, before the window gets another size.
 *
 * After a resize the outer size is new for a moment while the inner one is still the old one. When another display comes
 * into the window just then, the frame that was measured before is used.
 *
 * @param zoom zoom factor of the window
 */
export const measureWindowFrame = (zoom: number): type_windowFrame => {
    const now = performance.now();
    if (now - lastTime > resizeTime) {
        frame = {
            width: window.outerWidth - window.innerWidth * zoom,
            height: window.outerHeight - window.innerHeight * zoom,
        };
    }
    lastTime = now;
    return frame;
};
