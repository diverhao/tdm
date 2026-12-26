import { Log } from "../../../common/Log";
import { getScrollLeft, getScrollTop } from "../../global/GlobalVariables";

/**
 * Show and remove the small pop-up that peeks at a channel name in a display.
 *
 * Owned by the Root of a display, which creates it and exposes it through
 * `getPeekComponents()`.
 */
export class PeekComponents {
    private _channelNamePeekDivId = "";

    getChannelNamePeekDivId = () => {
        return this._channelNamePeekDivId;
    };

    setChannelNamePeekDivId = (newId: string) => {
        this._channelNamePeekDivId = newId;
    };

    removeChannelNamePeekDiv = () => {
        document.getElementById(this.getChannelNamePeekDivId())?.remove();
        this.setChannelNamePeekDivId("");
    }

    /** Show one or several channel names above this place, and copy them to the clipboard. */
    createChannelNamePeekDiv = async (left: number, top: number, channelName: string | string[]) => {
        const id = `channel-name-peek-div`;

        // remove the peek div if there is a residual one
        document.getElementById(id)?.remove();

        if (channelName !== undefined) {
            const channelNamePeekDiv = document.createElement("div");
            const text = Array.isArray(channelName)
                ? channelName.map(name => name.trim()).filter(name => name !== "").join("\n")
                : `${channelName}`;
            channelNamePeekDiv.innerText = text;
            channelNamePeekDiv.setAttribute("id", id);
            this.setChannelNamePeekDivId(id);
            channelNamePeekDiv.style.position = `absolute`;
            channelNamePeekDiv.style.fontFamily = `Courier Prime`;
            channelNamePeekDiv.style.padding = `3px`;
            channelNamePeekDiv.style.borderRadius = `2px`;
            // beside the right border of the window a long name needs the same width as elsewhere
            channelNamePeekDiv.style.width = `max-content`;
            channelNamePeekDiv.style.maxWidth = `100%`;
            channelNamePeekDiv.style.boxSizing = `border-box`;
            channelNamePeekDiv.style.left = `${getScrollLeft()}px`;
            channelNamePeekDiv.style.top = `${getScrollTop()}px`;
            channelNamePeekDiv.style.color = `yellow`;
            channelNamePeekDiv.style.border = `solid 1px rgba(150, 150, 150, 1)`;
            channelNamePeekDiv.style.outline = `solid 0.5px black`;
            channelNamePeekDiv.style.backgroundColor = `rgba(50,50,50,1)`;
            channelNamePeekDiv.style.userSelect = `none`;
            document.body.appendChild(channelNamePeekDiv);
            this.moveChannelNamePeekDiv(left, top);
            // copy channel name to clipboard
            try {
                await navigator.clipboard.writeText(text);
            } catch (e) {
                Log.error(e);
            }
        }
    }

    /** Move the pop-up above this place, inside of what the window shows of the page. */
    moveChannelNamePeekDiv = (left: number, top: number) => {
        const channelNamePeekDiv = document.getElementById(this.getChannelNamePeekDivId());
        if (channelNamePeekDiv === null) {
            return;
        }
        const { offsetWidth: width, offsetHeight: height } = channelNamePeekDiv;
        const maxLeft = getScrollLeft() + document.documentElement.clientWidth - width;
        channelNamePeekDiv.style.left = `${Math.max(Math.min(left - width / 2, maxLeft), getScrollLeft())}px`;
        channelNamePeekDiv.style.top = `${Math.max(top - height, getScrollTop())}px`;
    }
}
