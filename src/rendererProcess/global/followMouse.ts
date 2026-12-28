/**
 * Follow the mouse after its left button went down, also outside of the element and of the window, until the button goes up.
 *
 * @param start the press of the button
 * @param onMove the mouse has moved. The position of the release counts, too.
 * @param onEnd the button is up. The page does not see each release, for example when a dialog has come between: then
 *              the next movement without a pressed button is the end, and it moves nothing.
 *
 * @returns stops it without onEnd()
 */
export function followMouse(start: { clientX: number, clientY: number }, onMove: (event: MouseEvent) => void, onEnd: () => void): () => void {
    const listeners = new AbortController();
    const { signal } = listeners;
    let { clientX, clientY } = start;
    const move = (event: MouseEvent) => {
        event.preventDefault();
        ({ clientX, clientY } = event);
        onMove(event);
    };
    const end = () => {
        listeners.abort();
        onEnd();
    };
    window.addEventListener("mousemove", (event: MouseEvent) => event.buttons === 0 ? end() : move(event), { signal });
    window.addEventListener("mouseup", (event: MouseEvent) => {
        if ((event.buttons & 1) !== 0) {
            // another button was released, the drag goes on
            return;
        }
        if (event.clientX !== clientX || event.clientY !== clientY) {
            move(event);
        }
        end();
    }, { signal });
    return () => listeners.abort();
}
