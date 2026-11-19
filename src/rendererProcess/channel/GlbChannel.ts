import { parseIaChannelName, type_IaValue, verifyChannelName } from "../../common/Epics";
import { EpicsDate } from "../../common/EpicsTime";
import type { type_iaChannelInfo } from "../../common/GlobalVariables";
import { Log } from "../../common/Log";
import { ChannelState, g_widgets1 } from "../global/GlobalVariables";
import type { ChannelsManager } from "./ChannelsManager";
import { IaChannel } from "./IaChannel";


/**
 * Global channel class.
 *
 * A global channel (`glb://`) is shared by all display windows in this TDM
 * instance. Unlike a local channel (`loc://`), its name is not tied to a window,
 * so every window that uses the same name sees the same value.
 */
export class GlbChannel extends IaChannel {

    constructor(channelInfo: type_iaChannelInfo, widgetKey: string, channelsManager: ChannelsManager) {
        super(channelInfo, widgetKey, channelsManager);
    }

    // --------------------- GET, PUT, MONITOR ---------------------------------

    /**
     * Ask the main process for this channel's current value, enum choices and timestamp.
     *
     * This should be the first operation on the channel. The main process creates
     * the global channel if it does not exist yet, then replies with the result,
     * which is handled by {@link handleGetResult}.
     * For global channels there is no separate metadata, so this returns the same
     * data as a GET.
     *
     * Fire-and-forget: returns immediately without waiting for the reply. If the
     * channel cannot be created, no reply is sent.
     */
    getMeta = () => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const ipcManager = displayWindowClient.getIpcManager();

        ipcManager.sendFromRendererProcess("global-channel-get-meta",
            {
                channelName: this.getChannelName(),
            }
        );
    };

    /**
     * Ask the main process for this channel's current value, enum choices and timestamp.
     *
     * The main process replies with the result, which is handled by
     * {@link handleGetResult}.
     *
     * Fire-and-forget: returns immediately without waiting for the reply. If the
     * channel cannot be created, no reply is sent.
     */
    get = (): void => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const ipcManager = displayWindowClient.getIpcManager();

        ipcManager.sendFromRendererProcess("global-channel-get",
            {
                channelName: this.getChannelName(),
            }
        )
    };

    put = async (value: type_IaValue) => {
        let channelName = this.getChannelName();
        g_widgets1
            .getRoot()
            .getDisplayWindowClient()
            .getIpcManager()
            .sendFromRendererProcess("global-channel-put",
                {
                    channelName: channelName,
                    value: value,
                }
            )
    };

    // ------------- lifecycle ----------------

    destroy = (widgetKey: string) => {
        // unbind the widget
        this.getWidgetKeys().delete(widgetKey);

        // Fully release the channel after its final widget unbound.
        if (this.getWidgetKeys().size === 0) {
            this.setState(ChannelState.NOT_CONNECTED);
            g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("destroy-global-channel",
                {
                    channelName: this.getChannelName()
                }
            );
        }
    };

}
