import type { Hls } from "../../lazy/hls";
import { Log } from "../../../common/Log";

/** Time before a broken stream is tried again [ms]. */
export const retryDelay = 5000;

/** The part of the video that is kept after it was shown [s]. The player loads an older part again when the user goes back to it. */
const backBufferLength = 30;

/**
 * Show an HLS stream in a video element. A stream that breaks off is tried again until the
 * returned function stops the player.
 *
 * @param showBroken invoked when the stream breaks off, and when it is there again
 */
export const playHlsStream = (HlsPlayer: typeof Hls, video: HTMLVideoElement, url: string, showBroken: (isBroken: boolean) => void): (() => void) => {
    let retryTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    let isBroken = false;
    // the last playlist of a live stream: its quality level and the number of its first segment
    let lastPlaylist: { level: number; startSN: number } | undefined = undefined;

    const hls = new HlsPlayer({
        debug: false,
        enableWorker: true,
        backBufferLength,
    });

    const reloadStream = () => {
        if (hls.levels.length === 0) {
            // the playlist has never arrived
            hls.loadSource(url);
        } else {
            hls.startLoad();
        }
    };

    /** Do something that gives the video element a new source. That stops the video, so it is started again. */
    const replaceVideoSource = (replace: () => void) => {
        const isPlaying = !video.paused;
        replace();
        if (isPlaying) {
            video.play().catch((error) => Log.error("Cannot resume video stream", url, error));
        }
    };

    hls.on(HlsPlayer.Events.FRAG_LOADED, () => {
        if (isBroken) {
            isBroken = false;
            showBroken(false);
        }
    });

    // An encoder that was started again counts its segments from 0. The player has segments with these numbers already,
    // the video would stand still until the numbers are higher than before.
    hls.on(HlsPlayer.Events.LEVEL_LOADED, (_event, { level, details }) => {
        const isRestarted = details.live && lastPlaylist?.level === level && details.endSN < lastPlaylist.startSN;
        lastPlaylist = isRestarted ? undefined : { level, startSN: details.startSN };
        if (isRestarted) {
            clearTimeout(retryTimer);
            replaceVideoSource(() => hls.loadSource(url));
        }
    });

    hls.on(HlsPlayer.Events.ERROR, (_event, data) => {
        // the player handles the other errors, but it stops loading after a fatal one
        if (!data.fatal) {
            return;
        }
        if (!isBroken) {
            isBroken = true;
            Log.error("Video stream", url, "failed:", data.type, data.details);
            showBroken(true);
        }
        clearTimeout(retryTimer);
        if (data.type === HlsPlayer.ErrorTypes.NETWORK_ERROR) {
            retryTimer = setTimeout(reloadStream, retryDelay);
        } else if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR) {
            retryTimer = setTimeout(() => replaceVideoSource(() => hls.recoverMediaError()), retryDelay);
        } else {
            hls.destroy();
        }
    });

    hls.loadSource(url);
    hls.attachMedia(video);

    return () => {
        clearTimeout(retryTimer);
        hls.destroy();
    };
};
