import * as React from "react";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../common/GlobalVariables";
import { ElementDropDownMenu } from "../helperWidgets/SharedElements/DropDownMenu";
import { Log } from "../../common/Log";
import { MainWindowClient, mainWindowState } from "../windows/MainWindow/MainWindowClient";
import { generateDefaultProfile } from "../../common/ProfileCategoryGenerators";
import { getBasePath, mainWindowBackgroundStyle } from "../global/GlobalVariables";
import { moveShownProperty } from "./moveShownProperty";

// common settings in the profiles file, not a profile
const FOR_ALL_PROFILES = "For All Profiles";

export class MainWindowStartupPage {
    private _mainWindowClient: MainWindowClient;
    forceUpdate: any = () => { }

    constructor(mainWindowClient: MainWindowClient) {
        this._mainWindowClient = mainWindowClient;
    }

    // ------------------------- profiles -------------------------

    /**
     * Save the profiles to hard drive, and update the display.
     * 
     * If the profiles failed to be saved, only show warning message, do not revert the profile on this page.
     */
    private saveProfilesAndUpdate = () => {
        this.getMainWindowClient().saveProfiles();
        this.forceUpdate();
    };

    /**
     * Move the profile before the previous (-1) or after the next (1) one on this page.
     */
    private moveProfile = (name: string, direction: -1 | 1) => {
        const profiles = this.getMainWindowClient().getProfiles();
        if (moveShownProperty(profiles, name, direction, otherName => otherName !== FOR_ALL_PROFILES)) {
            this.saveProfilesAndUpdate();
        } else {
            Log.error(`Failed to move the profile ${direction === -1 ? "up" : "down"}: it either does not exist or it is already the ${direction === -1 ? "first" : "last"} profile.`);
        }
    };

    /**
     * Copy a profile, save the profiles and update the display.
     * 
     * If name is an empty string, create a new default profile with name Untitled-1.
     */
    private cloneProfile = (name: string) => {
        const profiles = this.getMainWindowClient().getProfiles();
        let newName = `${name}-1`;
        if (name === "") {
            newName = "Untitled-1";
        }

        while (Object.keys(profiles).includes(newName)) {
            newName = `${newName}-1`;
        }

        profiles[newName] = profiles[name] !== undefined ? structuredClone(profiles[name]) : generateDefaultProfile();
        this.saveProfilesAndUpdate();
    };

    // ------------------------- log file -------------------------

    /**
     * Ask for the log file name and save it
     */
    private changeLogFile = async () => {
        const newName = await this.getMainWindowClient().getPrompt().showInputBox({
            text: "Log File Name",
            defaultContent: this.getLogFileFromProfiles().trim(),
        });
        if (newName === undefined) {
            return;
        }
        if (this.setLogFileToProfile(newName)) {
            this.saveProfilesAndUpdate();
        } else {
            Log.error("Failed to change the log file: the profiles do not have this setting.");
        }
    };

    getLogFileFromProfiles = () => {
        try {
            const profiles = this.getMainWindowClient().getProfiles();
            const logFileName = profiles[FOR_ALL_PROFILES]["Log"]["General Log File"]["value"];
            if (typeof logFileName === "string") {
                return logFileName;
            } else {
                return "";
            }
        } catch (e) {
            return "";
        }
    }

    setLogFileToProfile = (newName: string) => {
        try {
            const profiles = this.getMainWindowClient().getProfiles();
            profiles[FOR_ALL_PROFILES]["Log"]["General Log File"]["value"] = newName;
            return true;
        } catch (e) {
            return false;
        }
    }

    // ------------------------- elements -------------------------

    getElement = (): React.JSX.Element => {
        return <this._Element></this._Element>;
    };

    private _Element = () => {
        const [, updateState] = React.useState({});
        this.forceUpdate = () => { updateState({}) };
        const style = {
            position: "relative",
            left: 0,
            top: 0,
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "flex-start",
            fontFamily: defaultFontFamily,
            fontSize: defaultFontSize,
            fontStyle: defaultFontStyle,
            fontWeight: defaultFontWeight,
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                <this._ElementBackground />
                <this._ElementTdmLogo />
                <this._ElementTitle />
                <this._ElementIntroduction />
                <this._ElementProfiles />
            </div >
        );
    };

    /**
     * background for this page
     */
    private _ElementBackground = () => {
        const style = {
            position: "absolute",
            zIndex: -100,
            width: "100%",
            height: "100%",
            overflow: "visible",
            pointerEvents: "none",
            ...mainWindowBackgroundStyle
        } as React.CSSProperties;

        return (
            <div
                className="tdm-startup-background"
                style={style}
            >
                <style>{`
                    @keyframes tdm-startup-background-drift {
                        0% {
                            background-position: 0% 0%, 100% 0%, 100% 100%, 0% 0%;
                        }
                        50% {
                            background-position: 100% 30%, 0% 70%, 35% 0%, 0% 0%;
                        }
                        100% {
                            background-position: 20% 100%, 78% 100%, 0% 42%, 0% 0%;
                        }
                    }

                    @media (prefers-reduced-motion: reduce) {
                        .tdm-startup-background {
                            animation: none !important;
                        }
                    }
                `}</style>
                <this._ElementBackgroundContainer
                    top={20}
                    left={10}
                    fileName={`${getBasePath()}/webpack/resources/webpages/atom.svg`}
                ></this._ElementBackgroundContainer>

                <this._ElementBackgroundContainer
                    top={30}
                    left={90}
                    fileName={`${getBasePath()}/webpack/resources/webpages/star.svg`}
                ></this._ElementBackgroundContainer>

                <this._ElementBackgroundContainer
                    top={140}
                    left={0}
                    fileName={`${getBasePath()}/webpack/resources/webpages/dna.svg`}
                ></this._ElementBackgroundContainer>

                <this._ElementBackgroundContainer
                    top={100}
                    left={40}
                    fileName={`${getBasePath()}/webpack/resources/webpages/chemistry.svg`}
                ></this._ElementBackgroundContainer>
            </div>
        );
    };

    /**
     * container for background pictures
     */
    private _ElementBackgroundContainer = ({ fileName, top, left }: any) => {
        const style = {
            position: "absolute",
            width: "70",
            height: "70",
            top: `${top}`,
            left: `${left}`,
            overflow: "visible",
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                <img src={fileName}></img>
            </div>
        );
    };

    /**
     * TDM logo on top of the window
     */
    private _ElementTdmLogo = () => {
        const style = {
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            height: "20%",
            userSelect: "none",
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                <img src={`${getBasePath()}/webpack/resources/webpages/icon-linux.svg`} width="60px" height="60px"></img>
            </div>
        );
    };

    /**
     * the "Choose a TDM profile" title on top
     */
    private _ElementTitle = () => {
        const style = {
            color: "#2c2c2c",
            fontSize: 25,
            fontWeight: "normal",
            userSelect: "none",
            marginBottom: 15,
        } as React.CSSProperties;

        return <div
            style={style}
        >Choose a TDM profile</div>;
    };

    /**
     * Brief introduction to TDM and the concept of profile
     */
    private _ElementIntroduction = () => {
        const logFileOkToUse = this.getLogFileFromProfiles() === this.getMainWindowClient().getLogFileName() && this.getMainWindowClient().getLogFileName().trim() !== "";
        const style = {
            marginLeft: "25%",
            marginRight: "25%",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            flexDirection: "column",
            fontSize: 15,
            marginBottom: 15,
            // a long file name would be cut at both ends
            overflowWrap: "anywhere",
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                <div>
                    With TDM Profiles{" "}
                    <span
                        style={{
                            textDecoration: "underline dotted",
                        }}
                    >
                        <this._ElementProfilesActions />
                    </span>
                    , you can monitor and control EPICS channels in a self-contained consistent environment. Please choose a profile or create a
                    new one. Below are the profiles stored in
                </div>
                <this._ElementProfilesFileName />
                <div>
                    {
                        logFileOkToUse === true ?
                            `TDM is writing log to ${this.getLogFileFromProfiles()}.`
                            :
                            this.getLogFileFromProfiles().trim() === "" ?
                                `Log file is not set in setting file.`
                                :
                                `Log file is set as ${this.getLogFileFromProfiles()}, but it is not accessible. Please provide an absolute file name path that is writable.`
                    }
                    {" "}
                    Click {" "}
                    <span
                        style={{
                            cursor: "pointer",
                            textDecoration: "underline dotted",
                        }}
                        onClick={this.changeLogFile}
                    >
                        here
                    </span> {" "}
                    to change it.
                </div>
            </div>
        );
    };

    /**
     * Dropdown menu for actions applicable to the profile.
     */
    private _ElementProfilesActions = () => {
        const mainProcessMode = this.getMainWindowClient().getMainProcessMode();

        return (
            (mainProcessMode === "desktop") ?
                <ElementDropDownMenu
                    callbacks={{
                        "Open profiles file": () => this.getMainWindowClient().getIpcManager().sendFromRendererProcess("open-profiles", {}),
                        "Save profiles as": () => {
                            this.getMainWindowClient().getIpcManager().sendFromRendererProcess("save-profiles-as", {
                                modifiedProfiles: this.getMainWindowClient().getProfiles()
                            })
                        },
                    }}
                    fontSize={15}
                >
                </ElementDropDownMenu>
                :
                <>
                    TDM profiles
                </>
        )
    };

    /**
     * the name of the profiles file in <_ElementIntroduction />
     */
    private _ElementProfilesFileName = () => {
        const profilesFileName = this.getMainWindowClient().getProfilesFileName();
        const style = {
            marginTop: 0
        } as React.CSSProperties;

        return (
            <p
                style={style}
            >
                {profilesFileName === "" ? (
                    <>
                        <div style={{ color: "red" }}>
                            Warning: current profiles are not saved on hard drive! Please click{" "}
                            <span
                                onMouseDown={(event: any) => {
                                    event.preventDefault();
                                    this.getMainWindowClient()
                                        .getIpcManager()
                                        .sendFromRendererProcess("save-profiles-as", {
                                            modifiedProfiles: this.getMainWindowClient().getProfiles()
                                        });
                                }}
                            >
                                here
                            </span>{" "}
                            to save it.
                        </div>
                    </>
                ) : (
                    profilesFileName
                )}
            </p>
        );
    };

    /**
     * profiles buttons and add-new-profile button
     */
    private _ElementProfiles = () => {
        const profiles = this.getMainWindowClient().getProfiles();
        const profilesNames = Object.keys(profiles);
        const style = {
            display: "inline-flex",
            flexDirection: "row",
            justifyContent: "center",
            flexWrap: "wrap",
            paddingLeft: "10%",
            paddingRight: "10%",
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                {/* profiles buttons */}
                {
                    profilesNames.map((profileName, index) => {
                        if (profileName === FOR_ALL_PROFILES) {
                            return null;
                        } else {
                            return (
                                <this._ElementProfile
                                    key={`${profileName}-${index}`}
                                    profileName={profileName}
                                />
                            );
                        }
                    })
                }
                {/* add-new-profile button */}
                <this._ElementNewProfile />
            </div>
        )
    }

    /**
     * block for one profile 
     */
    private _ElementProfile = ({ profileName }: { profileName: string }) => {
        return (
            <this._ElementProfileWrapper>
                <this._ElementProfileBlock profileName={profileName} />
                <this._ElementMoreAction profileName={profileName} />
            </this._ElementProfileWrapper>
        );
    };

    /**
     * the create-a-new-profile block
     */
    private _ElementNewProfile = () => {
        const mainProcessMode = this.getMainWindowClient().getMainProcessMode();
        return (
            (mainProcessMode === "desktop") ?
                <this._ElementProfileWrapper>
                    <this._ElementProfileBlock profileName={"+"}></this._ElementProfileBlock>
                </this._ElementProfileWrapper>
                : null
        )
    }

    /**
     * hold the appearance of the profile block
     */
    private _ElementProfileWrapper = ({ children }: { children: React.ReactNode }) => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        const style = {
            position: "relative",
            display: "flex",
            flexDirection: "column",
            width: "120px",
            height: "120px",
            borderRadius: "8px",
            borderColor: "grey",
            borderWidth: "2px",
            borderStyle: "none",
            margin: "10px",
            boxShadow: "0px 0px 0px 0px white",
            userSelect: "none",
            color: "rgb(64, 64, 64)",
            fontSize: "13px",
            alignItems: "flex-end",
            justifyContent: "flex-start",
            backgroundColor: "rgb(217, 217, 217)",
        } as React.CSSProperties;

        const handleMouseEnter = () => {
            if (elementRef.current !== null) {
                elementRef.current.style["backgroundColor"] = "lightblue";
                elementRef.current.style["cursor"] = "pointer";
            }
        };

        const handleMouseLeave = () => {
            if (elementRef.current !== null) {
                elementRef.current.style["backgroundColor"] = "rgb(217, 217, 217)";
                elementRef.current.style["cursor"] = "default";
            }
        };

        return (
            <div
                ref={elementRef}
                style={style}
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
            >
                {children}
            </div>
        )
    }

    /**
     * hold the functionalities of the profile block
     */
    private _ElementProfileBlock = ({ profileName }: { profileName: string }) => {

        const mainProcessMode = this.getMainWindowClient().getMainProcessMode();

        // when the user drags and drops tdl files to this particular profile element,
        // we select this profile and open these tdl files
        const handleDrop = React.useCallback((event: React.DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();
            // "+" is not a profile
            if (profileName === "+" || this.getMainWindowClient().getSelectedProfileName() !== "") {
                return;
            }
            const tdlFileNames: string[] = [];
            for (const file of event.dataTransfer.files) {
                // only the preload script can tell the full name of a file
                const tdlFileName = (window as any).electronAPI?.getFilePath?.(file);
                if (typeof tdlFileName === "string" && tdlFileName !== "") {
                    tdlFileNames.push(tdlFileName);
                }
            }
            if (tdlFileNames.length === 0) {
                return;
            }
            this.getMainWindowClient().getIpcManager().sendFromRendererProcess("profile-selected",
                {
                    selectedProfileName: profileName,
                    args: {
                        macros: [],
                        settings: "",
                        profile: profileName,
                        alsoOpenDefaults: false,
                        fileNames: tdlFileNames,
                        attach: -1,
                        flexibleAttach: true,
                        cwd: "",
                        mainProcessMode: "desktop",
                        httpServerPort: 3000,
                        httpServerBasePath: "/",
                        site: "",
                    }
                }
            );
        }, [profileName]);

        const handleClick = React.useCallback(() => {
            // the create-a-new-profile block: create a new profile
            if (profileName === "+") {
                this.cloneProfile("");
                return;
            }

            // in web mode the profile is selected when the web server starts
            if (mainProcessMode === "desktop") {
                Log.info("Selected profile", profileName);
                // tell the main process to create the corresponding EPICS CA context
                // after that, the main process sends back the `after-profile-selected` event
                this.getMainWindowClient().getIpcManager().sendFromRendererProcess("profile-selected",
                    {
                        selectedProfileName: profileName
                    }
                );
            }
        }, [profileName, mainProcessMode]);

        return (
            <div style={{
                position: "absolute",
                display: "flex",
                width: "100%",
                height: "100%",
                fontSize: "13px",
                textAlign: "center",
                overflowY: "hidden",
                // a long name without spaces would be cut at both ends
                overflowWrap: "anywhere",
                alignItems: "center",
                justifyContent: "center",
            }}
                onClick={handleClick}
                onDrop={handleDrop}
            >
                {profileName}
            </div>
        )
    }

    /**
     * Dropdown menu for actions of a profile block
     */
    private _ElementMoreAction = ({ profileName }: { profileName: string }) => {
        const mainProcessMode = this.getMainWindowClient().getMainProcessMode();
        const dropdownMenuCallbacks = {
            Edit: () => {
                this.getMainWindowClient().setState(mainWindowState.edit);
                this.getMainWindowClient().setEditingProfileName(profileName);
                this.getMainWindowClient().forceUpdate({});
            },
            "Move Up": () => {
                this.moveProfile(profileName, -1);
            },
            "Move Down": () => {
                this.moveProfile(profileName, 1);
            },
            "Clone": () => {
                this.cloneProfile(profileName);
            },
        };

        return (
            (mainProcessMode === "desktop") ?
                <ElementDropDownMenu callbacks={dropdownMenuCallbacks} /> : null
        )
    };

    // ------------------------- getters -------------------------

    getMainWindowClient = () => {
        return this._mainWindowClient;
    };
}
