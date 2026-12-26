import { setBit } from "../../../common/bits";
import type { type_pva_value } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import type { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

type type_heldButton = IpcDispWinToMainProc["push-button-held"];

/** How often the page of a held button is asked whether it is still there [ms]. */
const pageCheckInterval = 2000;
/** One late answer is no proof, this process may have been busy itself. */
const maxMissingAnswers = 2;

/** The number in a sample of a PV, `undefined` if there is none. */
const findNumber = (channelName: string, valuePvRequest: string | undefined, sample: unknown): number | undefined => {
    // the samples of a PVA channel start at the PV, also if the channel is one field of it
    const fields = channelName.startsWith("pva://")
        ? [...channelName.slice("pva://".length).split("/").slice(1), ...(valuePvRequest ?? "").split(".")]
        : ["value"];
    let value: any = sample;
    for (const field of fields) {
        if (field !== "") value = value?.[field];
    }
    return typeof value === "number" || typeof value === "bigint" ? Number(value) : undefined;
};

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
        const { widgetKey, channelName, valuePvRequest } = button;
        const releaseValue = this.calcReleaseValue(button);
        if (releaseValue === undefined) {
            Log.error("Cannot release", channelName, "for", widgetKey, "because its present value is not known");
            return;
        }
        Log.warn(`The page of window ${this.window.getId()} is gone while ${widgetKey} is held down, write`, releaseValue, "to", channelName);
        void this.window.getDisplayWindowChannelsManager().put(channelName, releaseValue, valuePvRequest);
    }

    /**
     * If the button owns one bit, this is the present value of the PV with this bit changed, as in twoStateWrite.ts.
     *
     * @returns undefined if there is nothing correct to write
     */
    private calcReleaseValue({ channelName, value, valuePvRequest, bit, signedSize }: type_heldButton): type_pva_value | undefined {
        if (bit === undefined) return value;
        const agent = this.window.getDisplayWindowChannelsManager().getChannelAgent(channelName);
        const present = findNumber(channelName, valuePvRequest, agent?.getPresentSample());
        if (present === undefined) return undefined;
        if (!Number.isFinite(present)) return value;
        const result = setBit(present, bit, Number(value), signedSize);
        return Number.isSafeInteger(result) ? result : undefined;
    }

    /**
     * When the network fails, the system may notice only after many minutes that the other side is gone. So the page is
     * asked again and again while a button is held. The web browser answers for it, also if the page itself is busy.
     */
    private startCheckingPage() {
        const client = this.window.getDisplayWindowIpc().getClient();
        if (this.checkTimer !== undefined || client === undefined) return;
        let numMissingAnswers = 0;
        const check = () => {
            if (numMissingAnswers === maxMissingAnswers) {
                Log.error(`The page of window ${this.window.getId()} does not answer while a push button is held down, end its connection`);
                // releaseAll() is called when it is closed
                client.terminate();
                return;
            }
            numMissingAnswers++;
            client.once("pong", () => { numMissingAnswers = 0; });
            client.ping();
        };
        check();
        this.checkTimer = setInterval(check, pageCheckInterval);
    }

    private stopCheckingPage() {
        clearInterval(this.checkTimer);
        this.checkTimer = undefined;
    }
}
