import * as React from "react";
import { SidebarComponent } from "./SidebarComponent";
import { DataViewer } from "../../widgets/DataViewer/DataViewer";

/**
 * Shows the number of channels of the Data Viewer in the sidebar. They are set up in the widget.
 */
export class SidebarDataViewerChannelNames extends SidebarComponent {
    _Element = () => {
        const mainWidget = this.getMainWidget() as DataViewer;
        return (
            <>
                <this._BlockTitle>
                    <b>
                        <b>{`Channels (${mainWidget.getChannelNames().length})`}</b>
                    </b>
                </this._BlockTitle>
                <div>Set up the channel names in the widget at operating mode.</div>
            </>
        );
    };

    // no need to update widget from this sidebar component
    updateWidget = () => { };
}
