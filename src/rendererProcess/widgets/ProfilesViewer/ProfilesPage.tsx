import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";

/** The name of a profile, a click on it shows or hides its contents. */
const ProfileButton = ({ profileName, profileJson }: { profileName: string; profileJson: Record<string, unknown> }) => {
    const [showJson, setShowJson] = React.useState(true);
    // the page is redrawn every second while the processes or the statistics are shown
    const profileText = React.useMemo(() => JSON.stringify(profileJson, null, 4), [profileJson]);
    return (
        <div
            style={{
                display: "inline-flex",
                flexDirection: "column",
                marginTop: 15,
            }}>
            <div style={{
                marginBottom: 10,
                cursor: "pointer",
            }}
                onMouseDown={() => {
                    setShowJson(!showJson);
                }}
            >
                {profileName}
                {showJson ?
                    <img src={`${getBasePath()}/webpack/resources/webpages/arrowUp.svg`} style={{
                        width: 8,
                        height: 8,
                        marginLeft: 15,
                    }}></img>
                    :
                    <img src={`${getBasePath()}/webpack/resources/webpages/arrowDown.svg`} style={{
                        width: 8,
                        height: 8,
                        marginLeft: 15,
                    }}></img>
                }
            </div>
            <div style={{
                display: showJson ? "inline-flex" : "none",
            }}>
                <code className="language-javascript" style={{
                    whiteSpace: "pre",
                }}>
                    {profileText}
                </code>
            </div>
        </div>
    )
};

/** The page with the profiles and the files that this TDM uses. */
export const ProfilesPage = ({ show, text }: { show: boolean; text: Record<string, any> }) => {
    // a widget in a display file has none of these, only the window that TDM opens has them
    const profiles: Record<string, any> = text["profiles"] ?? {};
    const logFileName = text["log-file-name"] ?? "";
    const logFileNameInProfiles = text["log-file-name-in-profiles"] ?? "";
    const logFileOkToUse = (logFileNameInProfiles.trim() === logFileName.trim()) && (logFileName.trim() !== "");

    return (
        <div style={{
            display: show ? "inline-flex" : "none",
            flexDirection: 'column',
        }}>
            <div>
                <hr></hr>
            </div>
            <div style={{
                color: "rgba(100, 100, 100, 1)",
                marginTop: 10,
                marginBottom: 10,
            }}>
                {g_widgets1.getRoot().getDisplayWindowClient().canUseWebGl() === true ? "This computer uses WebGL" : "This computer cannot use WebGL"}
            </div>
            <div>
                <hr></hr>
            </div>
            <div style={{
                color: "rgba(100, 100, 100, 1)",
                marginTop: 10,
                marginBottom: 10,
            }}>
                This TDM instance is using profiles from {`${text["profilesFileName"] ?? ""}`}
            </div>
            <div>
                <hr></hr>
            </div>
            <div style={{
                color: "rgba(100, 100, 100, 1)",
                marginTop: 10,
                marginBottom: 10,
            }}>
                You are currently using profile {text["selected-profile-name"]?.["Selected profile"]}.
            </div>
            <div>
                <hr></hr>
            </div>
            <div style={{
                color: "rgba(100, 100, 100, 1)",
                marginTop: 10,
                marginBottom: 10,
            }}>
                {
                    logFileOkToUse === true ?
                        `TDM is writing log to ${logFileName}`
                        :
                        logFileNameInProfiles.trim() === "" ?
                            `Log file is not set in setting file.`
                            :
                            `Log file is set as ${logFileNameInProfiles}, but it is not accessible. Please provide an absolute file name path that is writable.`
                }
            </div>
            <div>
                <hr></hr>
            </div>
            {Object.keys(profiles).map((profileName: string) => {
                const profileJson = profiles[profileName];
                return (
                    <ProfileButton
                        key={profileName}
                        profileName={profileName}
                        profileJson={profileJson}
                    >
                    </ProfileButton>
                )
            })
            }
        </div>
    )
};
