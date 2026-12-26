import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";

export type type_epicsStats = {
    udp: Record<string, any>,
    tcp: Record<string, Record<string, any>>,
};

/** Whether a channel or a TCP host fits to the filter: its name contains one of the words. */
const isShown = (channelNameOrTcp: string, filterText: string) => {
    if (filterText.trim() === "") {
        return true;
    }
    const filterTextArray = filterText.split(" ");
    for (let element of filterTextArray) {
        if (element.trim() === "") {
            continue;
        }
        if (channelNameOrTcp.toLowerCase().includes(element.toLowerCase().trim())) {
            return true;
        }
    }
    return false;
};

/** A click on the name opens a Probe. */
const ChannelName = ({ channelName }: { channelName: string }) => {
    const elementRef = React.useRef<HTMLDivElement>(null);
    return (
        <div
            ref={elementRef}
            style={{
                cursor: "pointer",
            }}
            onMouseEnter={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["outline"] = "3px solid rgba(180, 180, 180, 1)";
                }
            }}
            onMouseLeave={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["outline"] = "none";
                }
            }}
            onClick={() => {
                g_widgets1.getUtilityWindows().openProbeWindow([], channelName);
            }}

        >
            {channelName}
        </div>
    )
};

/** A click on the text opens a PV Table with all channels of the host. */
const ChannelsText = ({ channelNames }: { channelNames: string[] }) => {
    const elementRef = React.useRef<HTMLDivElement>(null);
    return (
        <div
            ref={elementRef}
            style={{
                cursor: "pointer",
            }}
            onMouseEnter={(event) => {
                event.preventDefault();
                if (elementRef.current !== null) {
                    elementRef.current.style["outline"] = "solid 3px rgba(150, 150, 150, 1)";
                }
            }}
            onMouseLeave={(event) => {
                event.preventDefault();
                if (elementRef.current !== null) {
                    elementRef.current.style["outline"] = "none";
                }
            }}
            onClick={() => {
                g_widgets1.getUtilityWindows().openPvTableWindow(undefined, channelNames);
            }}
        >
            channels
        </div>
    )
};

/** The channels of one host. The list can be collapsed. */
const ChannelNames = ({ channels, startIndex, filterText }: { channels: string[]; startIndex: number; filterText: string }) => {
    const [showAll, setShowAll] = React.useState(true);
    return (
        showAll === true ?
            <>
                {channels.map((channelName: string, index: number) => {
                    // filter out the channel
                    const showChannel = isShown(channelName, filterText);
                    if (showChannel === true || index === 0) {
                        return (
                            <tr key={`${channelName}-${index}`}
                                style={{
                                    backgroundColor: (index + startIndex) % 2 === 0 ? "rgba(230, 230, 230, 1)" : ""
                                }}
                            >
                                <td
                                    style={{
                                        display: "inline-flex",
                                        flexDirection: "row",
                                        justifyContent: "center",
                                        alignItems: "center",
                                    }}
                                >{
                                        index === 0 ?
                                            <>
                                                <ChannelsText
                                                    channelNames={channels}
                                                ></ChannelsText>
                                                &nbsp;
                                                ({channels.length})
                                                &nbsp;
                                                <img
                                                    style={{
                                                        cursor: "pointer",
                                                    }}
                                                    onClick={() => {
                                                        setShowAll(!showAll);
                                                    }}
                                                    src={`${getBasePath()}/webpack/resources/webpages/arrowDown-thin.svg`}
                                                    width="10px"
                                                    height="10px">

                                                </img>
                                            </> : ""}</td>
                                <td
                                >
                                    {showChannel === true ?
                                        <ChannelName
                                            channelName={channelName}
                                        ></ChannelName>
                                        :
                                        null
                                    }
                                </td>
                            </tr>
                        )
                    } else {
                        return null;
                    }
                })
                }
            </>
            :
            <tr
                style={{
                    backgroundColor: (startIndex) % 2 === 0 ? "rgba(230, 230, 230, 1)" : ""
                }}
            >
                <td
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "center",
                        alignItems: "center",
                    }}

                >
                    <ChannelsText
                        channelNames={channels}
                    ></ChannelsText>
                    &nbsp;
                    ({channels.length})
                    &nbsp;
                    <img
                        style={{
                            cursor: "pointer",

                        }}
                        onClick={() => {
                            setShowAll(!showAll);
                        }}
                        src={`${getBasePath()}/webpack/resources/webpages/arrowUp-thin.svg`}
                        width="10px"
                        height="10px">
                    </img>

                </td>
                <td
                >
                </td>
            </tr>

    )
};

const Filter = ({ channelFilterText, tcpFilterText, setChannelFilterText, setTcpFilterText }: {
    channelFilterText: string;
    tcpFilterText: string;
    setChannelFilterText: React.Dispatch<React.SetStateAction<string>>;
    setTcpFilterText: React.Dispatch<React.SetStateAction<string>>;
}) => {
    return (
        <div
            style={{
                display: "inline-flex",
                flexDirection: "column",
                justifyContent: "flex-start",
                alignItems: "flex-start",
            }}
        >
            <form
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    width: "100%",
                    marginBottom: 5,
                    justifyContent: "flex-start",
                    alignItems: "center",
                }}
                onSubmit={(event) => {
                    event.preventDefault();
                }}
            >
                <div style={{ width: "30%" }}>
                    Filter TCP hosts:&nbsp;
                </div>

                <input
                    style={{
                        width: "40%",
                        border: "solid 1px black",
                        outline: "none",
                    }}
                    value={tcpFilterText}
                    onChange={(event) => {
                        event.preventDefault();
                        setTcpFilterText(event.target.value);
                    }}
                >
                </input>
            </form>
            <form
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    width: "100%",
                    justifyContent: "flex-start",
                    alignItems: "center",
                }}
                onSubmit={(event) => {
                    event.preventDefault();
                }}
            >
                <div style={{ width: "30%" }}>
                    Filter channel names:&nbsp;
                </div>
                <input
                    style={{
                        width: "40%",
                        border: "solid 1px black",
                        outline: "none",
                    }}
                    value={channelFilterText}
                    onChange={(event) => {
                        event.preventDefault();
                        setChannelFilterText(event.target.value);
                    }}
                >
                </input>
            </form>
        </div>
    )
};

/** The area for the plot. The widget puts the DataViewer in here. */
const PlotArea = ({ show, resizePlot }: { show: boolean; resizePlot: () => void }) => {
    // the plot must be in the page before the size of its area is measured
    React.useEffect(() => {
        if (show) {
            resizePlot();
        }
    }, [show]);

    return <div
        id="DataViewerWrapper"
        style={{
            position: "relative",
            width: "100%",
            height: 450,
            display: show === true ? "inline-flex" : "none",
        }}
    >
    </div>
};

/**
 * The page with the statistics of the EPICS network traffic.
 *
 * @param resizePlot gives the plot the size of its area
 */
export const EpicsStatsPage = ({ show, epicsStats, resizePlot }: {
    show: boolean;
    epicsStats: type_epicsStats;
    resizePlot: () => void;
}) => {
    const [channelFilterText, setChannelFilterText] = React.useState("");
    const [tcpFilterText, setTcpFilterText] = React.useState("");

    return <div style={
        {
            display: show ? "inline-flex" : "none",
            flexDirection: 'column',
        }
    }>
        <div style={{
            color: "rgba(100, 100, 100, 1)",
        }}>
            <p>
                The EPICS network traffic for Channel Access. The byte rate only counts the payload in TCP or UDP packets.
            </p>
        </div>
        <Filter
            channelFilterText={channelFilterText}
            setChannelFilterText={setChannelFilterText}
            tcpFilterText={tcpFilterText}
            setTcpFilterText={setTcpFilterText}
        >
        </Filter>
        <h3>
            Number of bytes received in last second (TCP and UDP)
        </h3>
        <PlotArea show={show} resizePlot={resizePlot}></PlotArea>
        <h3>
            UDP
        </h3>
        <table>
            <colgroup>
                <col style={{ width: "70%" }} />
                <col style={{ width: "30%" }} />
            </colgroup>
            <tbody>
                {Object.keys(epicsStats["udp"]).map((name: string, index: number) => {
                    const value = epicsStats["udp"][name];
                    if (name.toLowerCase().includes("time")) {
                        return null
                    }
                    return <tr key={`${name}-${index}`}
                        style={{
                            backgroundColor: index % 2 === 0 ? "rgba(230, 230, 230, 1)" : ""
                        }}
                    >
                        <td>{name.replace(/([A-Z])/g, ' $1').toLowerCase()}</td>
                        <td>{value}</td>
                    </tr>
                })}
            </tbody>
        </table>
        <h3>
            TCP
        </h3>
        <table>
            <colgroup>
                <col style={{ width: "70%" }} />
                <col style={{ width: "30%" }} />
            </colgroup>
            <tbody>
                {Object.keys(epicsStats["tcp"]).map((hostName: string) => {
                    const hostInfo = epicsStats["tcp"][hostName];
                    const showTcp = isShown(hostName, tcpFilterText);

                    return <React.Fragment key={hostName}>
                        <tr>
                            <td><b>{`${hostName === "unresolved_channel_names" ?
                                "Unresolved channels"
                                :
                                hostName.split(":")[0] + ":" + hostName.split(":")[1]}`}</b></td>
                            <td></td>
                        </tr>

                        {
                            showTcp === true ?
                                Object.keys(hostInfo).map((name: string, index: number) => {
                                    const value = epicsStats["tcp"][hostName][name];
                                    if (name.toLowerCase().includes("time")) {
                                        return null
                                    }
                                    if (name === "channels") {
                                        return (
                                            <ChannelNames
                                                key={name}
                                                channels={value}
                                                startIndex={index}
                                                filterText={channelFilterText}
                                            >
                                            </ChannelNames>
                                        )
                                    } else {
                                        return (
                                            <tr key={`${name}-${index}`}
                                                style={{
                                                    backgroundColor: index % 2 === 0 ? "rgba(230, 230, 230, 1)" : ""
                                                }}
                                            >
                                                <td>{name.replace(/([A-Z])/g, ' $1').toLowerCase()}</td>
                                                <td>{value}</td>
                                            </tr>
                                        )
                                    }
                                })
                                : null}

                        <tr>
                            <td>&nbsp;</td>
                            <td></td>
                        </tr>
                    </React.Fragment>
                })}
            </tbody>
        </table>
    </div>
};
