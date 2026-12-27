import * as React from "react";
import { LINK, IMG, ARTICLE, P, H2 } from "../Elements"

export const Operation = (linkPath: string) => {
    return <Element linkPath={linkPath}></Element>
}

const Element = ({ linkPath }: { linkPath: string }) => {
    const registry = React.useRef<Record<string, string[]>>({});

    return (<ARTICLE registry={registry} linkPath={linkPath} title={"Operate"}>

        In the operation, TDM has 2 types of display windows: main window and display window. The main window is
        a centralized location for the current profile. The display window is for monitoring
        and controlling.

        <H2 registry={registry}>Main window</H2>

        <P>
            The main window comes with more than one dozen buttons on the upper area. Some of them are
            tools for a convenient operation. Others are for the operation.
        </P>

        <P>
            The bottom area shows the thumbnails of the opened display windows. It provides a quick overview
            of the current display windows on top of the operating system window manager. You can click each
            thumbnail to bring up the window, or mid-click it to close the window.
        </P>

        <P>
            The main window is not required to be opened all the time. You can close it and reopen it
            from the display window. TDM quits when the last visible window, main window or display window,
            is closed.
        </P>

        <H2 registry={registry}>Display window</H2>

        <P>
            There are 2 modes for a display window: operating mode and editing mode. In here
            we will introduce the operating mode. For editing mode, please refer to
            the <LINK to={"/Edit"}>Edit</LINK> chapter.
            In operating mode, the Channel Access client in the main process connects and monitors
            the EPICS PVs and update the values on the window, in short, the display window is "alive".
        </P>

        <P>
            All the operations for this window can be found in right click context menu.
            Depending on where you click the right button and the display's property,
            the context menu is slightly different.
            You can get a copy of the PV name by clicking the <code>Copy PV Names</code> over
            the widget. Another way is mid-clicking the widget, which peeks and copies the
            PV name of this widget (the best feature of <LINK link={"https://github.com/gnartohl/edm"}>EDM</LINK>).
        </P>

        <IMG src={"resources/help/operation-01.png"} width={"33%"}></IMG>

        <P>
            Most options in this menu are intuitive. One of them is the <code>Duplicate Display</code>,
            it creates a duplicate of the current display. The duplicate is not related to the original one,
            it is not saved on the hard drive. You can modify it without worrying about accidentally
            modifying the original one. It is also useful if the original display is not editable but we want
            to inspect the display.
        </P>

        <P>
            The <code>Copy All PV Values</code> or <code>Copy PV Values</code> copies all the available values of
            these PVs as a JSON text:
        </P>

        <code>&#123;</code>
        <code>&nbsp;&nbsp;&nbsp;&nbsp;"val1": 314,</code>
        <code>&nbsp;&nbsp;&nbsp;&nbsp;"val7": 565</code>
        <code>&#125;</code>

        <H2 registry={registry}>Limitations</H2>

        <P>
            TDM may be monitoring many PVs. Every time a new value arrives, the Channel Access
            client runs a callback sending the new data from main process to renderer processes.
            However, a new value may arrive at any time, in this way, the IPC mechanism may suffer
            from a traffic with large amount of packages. To reduce the IPC traffic, TDM
            uses a 10 Hz scheduler to periodically send all the new values in past 0.1 second
            from main process to renderer processes as a whole.
            In this way, the load on the main process is more predictable and manageable.
            The down side is that a new value normally waits for up to 0.1 second until it is sent, and then for
            the next redraw of the display window. Most widgets only show the last value of this time. It takes longer
            when the computer or the network is too busy, or when the connection is interrupted. The display window then
            gets the present value as soon as it is ready again, and values in between may be missing.
            Since the EPICS CA data package comes with its own
            timestamp, the time for the PV is still correct. It tells how old the value is, not when it was shown.
        </P>


    </ARTICLE>)
};
