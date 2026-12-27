import { Log } from "../../../common/Log";
import { g_widgets1 } from "../../global/GlobalVariables";

/** Asks the channel lookup server for names while the user types. Only the latest text gets an answer. */
export class ChannelNameLookup {
    private request: AbortController | undefined;

    /**
     * Find the channel names that match the text.
     *
     * @param show Receives the matching names. The list is empty when nothing matches, the text is
     * shorter than two characters, or the server does not answer.
     */
    search = async (text: string, show: (channelNames: string[]) => void): Promise<void> => {
        this.cancel();
        const client = g_widgets1.getRoot().getDisplayWindowClient();
        const query = text.trim().length >= 2 ? client.generateChannelLookupQuery(text) : "";
        if (query === "") {
            show([]);
            return;
        }
        const request = new AbortController();
        this.request = request;
        let channelNames: string[] = [];
        try {
            const response = await fetch(query, { signal: request.signal });
            if (!response.ok) {
                throw new Error(`the server answers with status ${response.status}`);
            }
            channelNames = Object.keys(await response.json());
        } catch (error) {
            if (!request.signal.aborted) {
                Log.error("Channel name lookup failed:", error);
            }
        }
        if (!request.signal.aborted) {
            show(channelNames);
        }
    };

    /** Forget the running search, for example because the input was left. */
    cancel = () => {
        this.request?.abort();
        this.request = undefined;
    };
}
