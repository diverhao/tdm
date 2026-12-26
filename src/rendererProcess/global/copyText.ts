import { Log } from "../../common/Log";

/**
 * Copy text to the clipboard and report if it worked. Browsers have no clipboard
 * on a page that comes over plain http from another computer.
 */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (error) {
        Log.error("Failed to copy to the clipboard:", error);
        return false;
    }
}
