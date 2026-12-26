import * as React from "react";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../common/GlobalVariables";
import type { IpcMainWinToMainProc } from "../../common/types/IpcEventArgType";
import { MainWindowClient } from "../windows/MainWindow/MainWindowClient";
import { ElementRectangleButton } from "../helperWidgets/SharedElements/RectangleButton";
import { findStartFolder } from "../widgets/FileBrowser/findStartFolder";
import { getBasePath, mainWindowBackgroundStyle } from "../global/GlobalVariables";

export class MainWindowProfileRunPage {
    private readonly _selectedProfile: Record<string, any>;
    private readonly _selectedProfileName: string = "";
    private _mainWindowClient: MainWindowClient;

    thumbnailGallery: Record<
        string,
        {
            image: string;
            windowName: string;
            tdlFileName: string;
        }
    > = {};

    // both are set when the page is shown
    forceUpdateThumbnailGallery = () => { };
    forceUpdateWsOpenerPort = () => { };

    constructor(mainWindowClient: MainWindowClient) {
        this._mainWindowClient = mainWindowClient;
        this._selectedProfileName = mainWindowClient.getSelectedProfileName();
        // make a local copy
        this._selectedProfile = structuredClone(mainWindowClient.getSelectedProfile());
    }

    // ------------------------- windows -------------------------

    /**
     * Open one of the windows that come with TDM
     */
    private openUtilityWindow = (
        utilityType: IpcMainWinToMainProc["create-utility-display-window"]["utilityType"],
        utilityOptions: Record<string, unknown> = {}
    ) => {
        this.getMainWindowClient().getIpcManager().sendFromRendererProcess("create-utility-display-window",
            {
                utilityType: utilityType,
                utilityOptions: utilityOptions,
                windowId: this.getMainWindowClient().getWindowId(),
            }
        );
    };

    createNewDisplay = () => {
        this.getMainWindowClient().getIpcManager().sendFromRendererProcess("create-blank-display-window",
            {
                windowId: this.getMainWindowClient().getWindowId(),
            }
        );
    };

    // ------------------------- elements -------------------------

    getElement = () => {
        return <this.ProfileRunPage></this.ProfileRunPage>
    }

    ProfileRunPage = () => {
        const refWsOpenerPort = React.useRef<HTMLDivElement>(null);
        const openFile = () => {
            // no tdl file name: the user selects the file
            this.getMainWindowClient().getIpcManager().sendFromRendererProcess("open-tdl-file",
                {
                    mode: "operating",
                    editable: false,
                    macros: [],
                    windowId: this.getMainWindowClient().getWindowId(),
                }
            );
        };
        const openRemoteFile = async () => {
            const mainWindowClient = this.getMainWindowClient();
            const prompt = mainWindowClient.getPrompt();
            const tdlFileName = await prompt.showInputBox({
                text: "Input remote file path",
                defaultContent: "",
            });

            if (typeof tdlFileName === "string") {
                this.getMainWindowClient().getIpcManager().sendFromRendererProcess("open-tdl-file",
                    {
                        tdlFileNames: [tdlFileName],
                        mode: "operating",
                        editable: false,
                        macros: [],
                        windowId: this.getMainWindowClient().getWindowId(),
                    }
                );
            }
        };

        // the first folder in the settings of the profile, or the home folder
        const openFileBrowser = () => {
            const openPath = findStartFolder({
                getTdlFileName: () => "",
                getProfileEntry: (category, entry) => this._selectedProfile[category]?.[entry]?.["value"],
            });
            this.openUtilityWindow("FileBrowser", { path: openPath, modal: false });
        };

        const [, forceUpdate] = React.useState({});

        this.forceUpdateWsOpenerPort = () => {
            forceUpdate({});
        };

        const newTdmProcess = () => {
            this.getMainWindowClient().getIpcManager().sendFromRendererProcess("new-tdm-process", {});
        }
        const openDefaultDisplayWindows = () => {
            this.getMainWindowClient().getIpcManager().sendFromRendererProcess("open-default-display-windows", {
                windowId: this.getMainWindowClient().getWindowId(),
            });
        }

        const openHelpWindow = () => {
            // special character ${tdm_root} is replaced by the main process
            const url = "file://${tdm_root}/dist/webpack/HelpWindow.html";
            this.getMainWindowClient().getIpcManager().sendFromRendererProcess("open-webpage", {
                url: url
            });
        }
        const quitTdmProcess = () => {
            this.getMainWindowClient().getIpcManager().sendFromRendererProcess("quit-tdm-process", { confirmToQuit: false });
        }
        const openTalhk = () => {
            // todo: include alarm handler server address
            this.openUtilityWindow("Talhk", { serverAddress: "http://127.0.0.1:4000" });
        }

        const buttonFunctions: Record<string, () => void> = {
            "Open file": openFile,
            "Open file from remote": openRemoteFile,
            "File Browser": openFileBrowser,
            "Create new display": this.createNewDisplay,
            "Open default windows": openDefaultDisplayWindows,
            "Data Viewer": () => this.openUtilityWindow("DataViewer", { channelNames: [] }),
            "Probe": () => this.openUtilityWindow("Probe", { channelNames: [] }),
            "Channel Graph": () => this.openUtilityWindow("ChannelGraph", { channelNames: [] }),
            "Seq Graph": () => this.openUtilityWindow("SeqGraph"),
            "PV Table": () => this.openUtilityWindow("PvTable", { channelNames: [] }),
            "PV Monitor": () => this.openUtilityWindow("PvMonitor", { channelNames: [] }),
            // "Talhk": openTalhk,
            "CaSnooper": () => this.openUtilityWindow("CaSnooper"),
            "Casw": () => this.openUtilityWindow("Casw"),
            "Calculator": () => this.openUtilityWindow("Calculator"),
            "Text Editor": () => this.openUtilityWindow("TextEditor", { fileName: "", fileContent: "" }),
            "Profile and runtime info": () => this.openUtilityWindow("ProfilesViewer"),
            "TDM Log": () => this.openUtilityWindow("LogViewer"),
            "New TDM process": newTdmProcess,
            "File Converter": () => this.openUtilityWindow("FileConverter"),
            "Help": openHelpWindow,
            "Exit": quitTdmProcess,
        };

        return (
            <div style={{
                display: "flex",
                justifyContent: 'center',
                alignItems: "flex-start",
                width: "100%",
                height: "100%",
                fontFamily: defaultFontFamily,
                fontSize: defaultFontSize,
                fontStyle: defaultFontStyle,
                fontWeight: defaultFontWeight,
                ...mainWindowBackgroundStyle
            }}>
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        width: "90%",
                        justifyContent: "center",
                        userSelect: "none",
                    }}
                >
                    <h1></h1>
                    <div style={{
                        display: "inline-flex",
                        justifyContent: "center",
                        alignItems: "center",
                    }}>
                        <img src={`${getBasePath()}/webpack/resources/webpages/icon-linux.svg`} width="60px"></img>
                    </div>
                    <div style={{
                        margin: 5,
                        display: "inline-flex",
                        position: "relative",
                        width: "100%",
                        justifyContent: "center",
                        alignItems: "center",
                    }}>
                        <h1
                            style={{
                                display: "inline-flex"
                            }}
                        >
                            {this._selectedProfileName}
                        </h1>
                        <div
                            ref={refWsOpenerPort}
                            style={{
                                position: "absolute",
                                top: 0,
                                right: 0,
                                color: "rgba(0,0,0,0)",
                                userSelect: "none",
                            }}
                            onMouseEnter={() => {
                                if (refWsOpenerPort.current !== null) {
                                    refWsOpenerPort.current.style["color"] = "rgba(0,0,0,1)";
                                }
                            }}
                            onMouseLeave={() => {
                                if (refWsOpenerPort.current !== null) {
                                    refWsOpenerPort.current.style["color"] = "rgba(0,0,0,0)";
                                }
                            }}
                        >
                            {this.getMainWindowClient().getWsOpenerPort()}
                        </div>
                    </div>
                    <div style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "flex-start",
                        flexWrap: "wrap",
                    }}>
                        {Object.keys(buttonFunctions).map((buttonText: string) => {
                            const func = buttonFunctions[buttonText];
                            return (
                                <ElementRectangleButton
                                    key={buttonText}
                                    handleClick={func}
                                    marginLeft={5}
                                    marginRight={5}
                                    marginBottom={5}
                                    marginTop={5}
                                    paddingLeft={0}
                                    paddingRight={0}
                                    paddingBottom={0}
                                    paddingTop={0}
                                    additionalStyle={{
                                        width: 100,
                                        height: 40,
                                        textAlign: "center",
                                    }}
                                >
                                    {buttonText}
                                </ElementRectangleButton>
                            )
                        })}
                    </div>
                    <this._ElementThumbnailGallery></this._ElementThumbnailGallery>
                </div>
            </div>
        );
    };

    _ElementThumbnailGallery = () => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdateThumbnailGallery = () => {
            forceUpdate({});
        };
        const [windowName, setWindowName] = React.useState("\u00A0");
        const [tdlFileName, setTdlFileName] = React.useState("\u00A0");
        return (
            <div
                style={{
                    width: "90%",
                    display: "inline-flex",
                    flexDirection: "column",
                }}
            >
                <div
                    style={{
                        width: "100%",
                        display: "inline-flex",
                        flexDirection: "column",
                    }}
                >
                    <div
                        style={{
                            margin: "5px",
                            width: "100%",
                        }}
                    >
                        {windowName === "" ? "\u00A0" : windowName}
                    </div>
                    <div
                        style={{
                            margin: "5px",
                            width: "100%",
                        }}
                    >
                        {tdlFileName === "" ? "\u00A0" : tdlFileName}
                    </div>
                </div>
                <div
                    style={{
                        width: "100%",
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "flex-start",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                    }}
                >
                    {Object.keys(this.thumbnailGallery).map((displayWindowId: string) => {
                        return (
                            <this._ElementThumbnail
                                key={displayWindowId}
                                displayWindowId={displayWindowId}
                                imageBase64={this.thumbnailGallery[displayWindowId]["image"]}
                                setWindowName={setWindowName}
                                setTdlFileName={setTdlFileName}
                            ></this._ElementThumbnail>
                        );
                    })}
                </div>
            </div>
        );
    };

    _ElementThumbnail = ({ displayWindowId, imageBase64, setWindowName, setTdlFileName }: {
        displayWindowId: string;
        imageBase64: string;
        setWindowName: (newName: string) => void;
        setTdlFileName: (newName: string) => void;
    }) => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        return (
            <div
                ref={elementRef}
                style={{
                    width: "100px",
                    height: "100px",
                    overflow: "hidden",
                    borderRadius: "5px",
                    border: "solid 1px rgba(150,150,150,1)",
                    margin: "5px",
                }}
                // left down
                onMouseDown={(event: React.MouseEvent) => {
                    event.preventDefault();
                    if (event.button === 0) {
                        this.getMainWindowClient().getIpcManager().sendFromRendererProcess("focus-window", { displayWindowId: displayWindowId });
                    }
                }}
                // mid click, onClick is only for left button
                onAuxClick={(event: React.MouseEvent) => {
                    event.preventDefault();
                    if (event.button === 1) {
                        this.getMainWindowClient().getIpcManager().sendFromRendererProcess("close-window", { displayWindowId: displayWindowId });
                        setWindowName("");
                        setTdlFileName("");
                    }
                }}
                onMouseEnter={() => {
                    if (elementRef.current !== null) {
                        elementRef.current["style"]["outline"] = "solid 2px rgba(150,150,150,1)";
                        elementRef.current["style"]["cursor"] = "pointer";
                    }
                    const windowName = this.thumbnailGallery[displayWindowId]["windowName"];
                    const tdlFileName = this.thumbnailGallery[displayWindowId]["tdlFileName"];
                    setWindowName(windowName);
                    setTdlFileName(tdlFileName);
                }}
                onMouseLeave={() => {
                    if (elementRef.current !== null) {
                        elementRef.current["style"]["outline"] = "none";
                        elementRef.current["style"]["cursor"] = "default";
                    }
                    setWindowName("");
                    setTdlFileName("");
                }}
            >
                <img style={{ width: "100%", height: "100%", objectFit: "contain" }} src={imageBase64}></img>
            </div>
        );
    };

    // ------------------------- thumbnails -------------------------

    updateThumbnailGallery = (
        data: Record<
            string,
            | {
                image: string;
                windowName?: string;
                tdlFileName?: string;
            }
            | undefined | null
        >
    ) => {
        for (let displayWindowId of Object.keys(data)) {
            const value = data[displayWindowId];
            if (value === null || value === undefined) {
                delete this.thumbnailGallery[displayWindowId];
            } else {
                const imageBase64 = value["image"];
                const windowName = value["windowName"];
                const tdlFileName = value["tdlFileName"];

                if (this.thumbnailGallery[displayWindowId] === undefined) {
                    this.thumbnailGallery[displayWindowId] = { image: "", windowName: "", tdlFileName: "" };
                }

                this.thumbnailGallery[displayWindowId]["image"] = imageBase64;

                if (windowName !== undefined) {
                    this.thumbnailGallery[displayWindowId]["windowName"] = windowName;
                }
                if (tdlFileName !== undefined) {
                    this.thumbnailGallery[displayWindowId]["tdlFileName"] = tdlFileName;
                }
            }
        }
        this.forceUpdateThumbnailGallery();
    };

    // ------------------------- getters -------------------------

    getMainWindowClient = () => {
        return this._mainWindowClient;
    };
}
