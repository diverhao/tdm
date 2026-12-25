import { Log } from "../../../common/Log";
import type { Root } from "../Root/Root";

/**
 * Show and remove the small pop-up that peeks at a channel name in a display.
 *
 * Owned by {@link Root}, which creates it and exposes it through
 * {@link Root.getPeekComponents}.
 */
export class PeekComponents {
    private readonly _root: Root;
    private _channelNamePeekDivId = "";

    /**
     * Create the peek helper for a display window.
     *
     * @param root Display root that owns this helper.
     */
    constructor(root: Root) {
        this._root = root;
    }

    /**
     * Return the display root that owns this helper.
     *
     * @returns The root supplied to the constructor.
     */
    getRoot = (): Root => {
        return this._root;
    };

    getChannelNamePeekDivId = () => {
        return this._channelNamePeekDivId;
    };
    setChannelNamePeekDivId = (newId: string) => {
        this._channelNamePeekDivId = newId;
    };
    removeChannelNamePeekDiv = () => {
        const channelNamePeekDivId = this.getChannelNamePeekDivId();
        const channelNamePeekDiv = document.getElementById(channelNamePeekDivId);
        channelNamePeekDiv?.remove();
        this.setChannelNamePeekDivId("");
    }

    // same as the DisplayWindowClient mouse down event
    createChannelNamePeekDiv = async (x: number, y: number, channelName: string | string[]) => {
        const id = `channel-name-peek-div`;
        const left = x;
        const top = y;

        // remove the peek div if there is a residual one
        const oldChannelNamePeekDiv = document.getElementById(id);
        oldChannelNamePeekDiv?.remove();

        // define the Div
        if (channelName !== undefined) {
            const channelNamePeekDiv = document.createElement("div");
            if (Array.isArray(channelName)) {
                let str = "";
                for (let element of channelName) {
                    if (element.trim() !== "") {
                        str = str + element.trim() + "\n";
                    }
                }
                if (str.endsWith("\n")) {
                    str = str.slice(0, -1);
                }
                channelNamePeekDiv.innerText = `${str}`;
            } else {
                channelNamePeekDiv.innerText = `${channelName}`;
            }
            channelNamePeekDiv.setAttribute("id", id);
            this.setChannelNamePeekDivId(id);
            channelNamePeekDiv.style.position = `absolute`;
            let width = channelNamePeekDiv.offsetWidth;
            let height = channelNamePeekDiv.offsetHeight;
            channelNamePeekDiv.style.fontFamily = `Courier Prime`;
            channelNamePeekDiv.style.padding = `3px`;
            channelNamePeekDiv.style.borderRadius = `2px`;
            channelNamePeekDiv.style.left = `${Math.max(left - width / 2, 0)}px`;
            channelNamePeekDiv.style.top = `${Math.max(top - height, 0)}px`;
            channelNamePeekDiv.style.color = `yellow`;
            // channelNamePeekDiv.style.outlineColor = `yellow`;
            channelNamePeekDiv.style.border = `solid 1px rgba(150, 150, 150, 1)`;
            channelNamePeekDiv.style.outline = `solid 0.5px black`;

            channelNamePeekDiv.style.backgroundColor = `rgba(50,50,50,1)`;
            channelNamePeekDiv.style.userSelect = `none`;
            document.body.appendChild(channelNamePeekDiv);
            width = channelNamePeekDiv.offsetWidth;
            height = channelNamePeekDiv.offsetHeight;
            channelNamePeekDiv.style.left = `${Math.max(left - width / 2, 0)}px`;
            channelNamePeekDiv.style.top = `${Math.max(top - height, 0)}px`;
            // copy channel name to clipboard
            try {
                await navigator.clipboard.writeText(`${channelName}`);
            } catch (e) {
                Log.error(e);
            }
        }
    }
}