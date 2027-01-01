/**
 * Provides document-level mouse behavior shared by renderer windows.
 *
 * The clients of the windows call these static methods during initialization.
 * It prevents native dragging of images and selected text throughout the
 * document, including images added dynamically after the window loads. In a display window it also knows whether the
 * left button is held down.
 */
export class Mouse {
    private static _isLeftButtonDown = false;

    static followLeftButton = () => {
        const updateButton = (event: MouseEvent) => {
            this._isLeftButtonDown = (event.buttons & 1) !== 0;
        };
        // before all other listeners, which may stop the event. The movement tells it if the button went up elsewhere.
        window.addEventListener("mousedown", updateButton, true);
        window.addEventListener("mousemove", updateButton, true);
        window.addEventListener("mouseup", updateButton, true);
        // On a Mac, Ctrl and the left button open a menu, and the page does not see that the button goes up.
        window.addEventListener("contextmenu", () => { this._isLeftButtonDown = false; }, true);
    };

    static isLeftButtonDown = (): boolean => {
        return this._isLeftButtonDown;
    };

    /**
     * When the element under the mouse is removed, for example because a display is loaded again or a menu is closed, the
     * mouse is over another element. Chromium (144, but not 140) sends "mouseover" there and says that the mouse comes
     * from the parent of the removed element, but this parent gets no "mouseout". It does the same when an element is only
     * moved, for example to another place in a list. React needs that event: without it there is neither onMouseEnter nor
     * onMouseLeave. So send it before React gets the "mouseover".
     */
    static sendMissingMouseOut = () => {
        let lastEntered: EventTarget | null = null;
        let lastLeft: EventTarget | null = null;
        // before all other listeners
        window.addEventListener("mouseout", (event) => { lastLeft = event.target; }, true);
        window.addEventListener("mouseover", (event) => {
            const { target, relatedTarget } = event;
            if (relatedTarget !== null && relatedTarget !== lastLeft) {
                // a moved element is still in the page
                const from = lastEntered instanceof Node && lastEntered.isConnected ? lastEntered : relatedTarget;
                if (from !== target) {
                    const { clientX, clientY, screenX, screenY, buttons, ctrlKey, shiftKey, altKey, metaKey } = event;
                    from.dispatchEvent(new MouseEvent("mouseout", {
                        bubbles: true, cancelable: true, composed: true, view: window, relatedTarget: target,
                        clientX, clientY, screenX, screenY, buttons, ctrlKey, shiftKey, altKey, metaKey,
                    }));
                }
            }
            lastLeft = null;
            lastEntered = target;
        }, true);
    };

    private static applyNoDragToImage = (image: HTMLImageElement) => {
        image.draggable = false;
    };

    private static applyNoDragToNode = (node: Node) => {
        if (node instanceof HTMLImageElement) {
            this.applyNoDragToImage(node);
            return;
        }

        if (node instanceof Element) {
            for (const image of node.querySelectorAll("img")) {
                this.applyNoDragToImage(image);
            }
        }
    };

    private static isDraggingSelectedText = (target: EventTarget | null): boolean => {
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
            return target.selectionStart !== null &&
                target.selectionEnd !== null &&
                target.selectionStart !== target.selectionEnd;
        }

        const selection = window.getSelection();
        return target instanceof Node &&
            selection !== null &&
            !selection.isCollapsed &&
            selection.toString().length > 0 &&
            selection.containsNode(target, true);
    };

    static disableImageAndTextDragging = () => {
        for (const image of document.querySelectorAll("img")) {
            this.applyNoDragToImage(image);
        }

        document.addEventListener("dragstart", (event) => {
            if (event.target instanceof HTMLImageElement || this.isDraggingSelectedText(event.target)) {
                event.preventDefault();
            }
        }, true);

        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const addedNode of mutation.addedNodes) {
                    this.applyNoDragToNode(addedNode);
                }
            }
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
        });
    };
}
