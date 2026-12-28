import type { type_pva_value } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import type { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

type type_heldButton = IpcDispWinToMainProc["push-button-held"];

/** How often the page of a held button is asked whether it is still there [ms]. */
const pageCheckInterval = 2000;
/** One late answer is no proof, this process may have been busy itself. */
const maxMissingAnswers = 2;

/**
 * The push buttons that are held down in the page of one window.
 *
 * The page writes the release value itself when the mouse button goes up. If its connection ends before that, the PV
 * would stay switched on, so the release value is written here.
 */
export class HeldPushButtons {
    private readonly window: DisplayWindowAgent;
    private readonly buttons = new Map<string, type_heldButton>();
    private checkTimer: NodeJS.Timeout | undefined = undefined;
    private stopListening: (() => void) | undefined = undefined;

    constructor(window: DisplayWindowAgent) {
        this.window = window;
    }

    hold(button: type_heldButton) {
        this.buttons.set(button.widgetKey, button);
        this.startCheckingPage();
    }

    /** The page has written the release value. */
    release(widgetKey: string) {
        this.buttons.delete(widgetKey);
        if (this.buttons.size === 0) this.stopCheckingPage();
    }

    /** The connection of the page has ended, or its window is closed. */
    releaseAll() {
        const buttons = [...this.buttons.values()];
        this.buttons.clear();
        this.stopCheckingPage();
        for (const button of buttons) this.writeReleaseValue(button);
    }

    private writeReleaseValue(button: type_heldButton) {
        const { widgetKey, channelName, valuePvRequest, stateName } = button;
        const channels = this.window.getDisplayWindowChannelsManager();
        const releaseValue = this.calcReleaseValue(button);
        if (releaseValue === undefined) {
            Log.error("Cannot release", channelName, "for", widgetKey, "because its present value is not known");
            return;
        }
        if (channels.isOutdated(channelName, releaseValue, valuePvRequest, stateName)) {
            Log.error("Cannot release", channelName, "for", widgetKey, "because the state", releaseValue, "is not", stateName, "any more");
            return;
        }
        Log.warn(`The page of window ${this.window.getId()} is gone while ${widgetKey} is held down, write`, releaseValue, "to", channelName);
        void channels.put(channelName, releaseValue, valuePvRequest);
    }

    /**
     * If the button owns one bit, this is the present value of the PV with this bit changed.
     *
     * @returns undefined if there is nothing correct to write
     */
    private calcReleaseValue({ channelName, value, valuePvRequest, bit, signedSize }: type_heldButton): type_pva_value | undefined {
        if (bit === undefined) return value;
        return this.window.getDisplayWindowChannelsManager().calcWord(channelName, valuePvRequest, Number(value), { bit, signedSize });
    }

    /**
     * When the network fails, the system may notice only after many minutes that the other side is gone. So the page is
     * asked again and again while a button is held. The web browser answers for it, also if the page itself is busy.
     */
    private startCheckingPage() {
        const client = this.window.getDisplayWindowIpc().getClient();
        if (this.checkTimer !== undefined || client === undefined) return;
        let numMissingAnswers = 0;
        const handlePong = () => { numMissingAnswers = 0; };
        client.on("pong", handlePong);
        this.stopListening = () => client.off("pong", handlePong);
        const check = () => {
            if (numMissingAnswers === maxMissingAnswers) {
                Log.error(`The page of window ${this.window.getId()} does not answer while a push button is held down, end its connection`);
                // releaseAll() is called when it is closed
                client.terminate();
                return;
            }
            numMissingAnswers++;
            client.ping();
        };
        check();
        this.checkTimer = setInterval(check, pageCheckInterval);
    }

    private stopCheckingPage() {
        clearInterval(this.checkTimer);
        this.checkTimer = undefined;
        this.stopListening?.();
        this.stopListening = undefined;
    }
}
