import * as React from "react";
import { LINK, IMG, ARTICLE, P, H2 } from "../Elements"

export const ConfigureWebServer = (linkPath: string) => {
    return <Element linkPath={linkPath}></Element>
}

const Element = ({ linkPath }: { linkPath: string }) => {
    const registry = React.useRef<Record<string, string[]>>({});

    return (<ARTICLE registry={registry} linkPath={linkPath} title={"Configure Web Server"}>

        <H2 registry={registry}>Configure server</H2>

        <P>
            The server uses the profile that is given with the <code>--profile</code> option, or the first one in the profiles file.
            The first page of the website is the first display in the <code>Default TDL Files</code> of
            the <code>EPICS Custom Environment</code> category.
        </P>

        <P>
            The visitors can only use the files in the folders of the default TDL files, in the <code>Default Search Paths</code>,
            and in the <code>File Browser Bookmarks</code>. They cannot run commands and scripts. The <code>--web-full-access</code> option
            removes these limits.
        </P>

        <H2 registry={registry}>Start server</H2>

        <P>
        TDM allows to run as a web server in the background, providing service to monitor the EPICS channels. 
        The server is started using the below command:
        </P>

        <code>
            ./TDM --main-process-mode web --http-server-port 3001
        </code>

        <P>
        where <code>./TDM</code> is the binary of the program. In here, we start the server in the <code>web</code> mode,
        with the port 3001. The default port is 3000. There is no GUI window pop up in the <code>web</code> mode. The
        program runs in the command line. A user on the same computer can visit the website through the web browser by typing
        </P>

        <code>
            http://localhost:3001
        </code>

        <P>
        TDM only accepts connections from its own computer. For users on other computers, a web server that works as reverse
        proxy, for example nginx, is needed in front of TDM. It must also forward the WebSocket connections.
        </P>

        <H2 registry={registry}>Main window</H2>

        <P>
            There is no main window in the <code>web</code> mode. The website starts with the default display, further
            displays are opened in new tabs of the web browser. Tools like Probe and Data Viewer can be opened from the right
            click context menu.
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
