import * as React from "react";

/** The value of an environment variable. The elements of a list are below each other. */
const EnvValue = ({ value }: { value: unknown }) => {
    return Array.isArray(value) ?
        <>
            {value.map((element: any, index: number) => {
                return (<React.Fragment key={index}>
                    {`${element}`} <br></br>
                </React.Fragment>
                )
            })}
        </>
        :
        `${value}`;
};

/** The page with the EPICS environment variables and where their values come from. */
export const EpicsEnvPage = ({ show, envJson }: { show: boolean; envJson: Record<string, Record<string, any>> | undefined }) => {
    // the main process sends an empty object when there is no EPICS context
    const envUser = envJson?.["User defined"] ?? {};
    const envOs = envJson?.["Operating system defined"] ?? {};
    const envDefault = envJson?.["EPICS default"] ?? {};
    const envSource = envJson?.["TDM uses"] ?? {};

    return (
        <div style={{
            display: show ? "inline-flex" : "none",
            flexDirection: 'column',
        }}>
            <div>
                <hr></hr>
            </div>
            <p style={{ margin: 0, marginBottom: 4, color: "rgba(100, 100, 100, 1)" }}>
                The table shows the environment variables used by TDM. The are all for EPICS.
            </p>
            <p style={{ margin: 0, marginBottom: 4, color: "rgba(100, 100, 100, 1)" }}>
                There are 3 sources
                that the environment come from: default, operating system, and user. TDM tries to use the user-defined
                value first. If it does not exist or not valid (shown as NOT SET in the table below),
                TDM will try the operating system defined value, then
                the default value. The values being used by TDM are in red color.
            </p>
            <p style={{ margin: 0, marginBottom: 0, color: "rgba(100, 100, 100, 1)" }}>
                The user-defined values can be set in profile editor.
            </p>
            <div>
                <hr></hr>
            </div>
            <table style={{ border: "none", borderCollapse: "collapse" }}>
                <tbody>
                    <tr style={{ backgroundColor: "rgba(210, 210, 210, 1)" }}>
                        <th align="left">
                            Environment variable name
                        </th>
                        <th align="left">
                            User
                        </th>
                        <th align="left">
                            Operation system
                        </th>
                        <th align="left">
                            Default
                        </th>
                    </tr>
                    {Object.keys(envSource).map((envName: string, index: number) => {
                        let envUserValue = envUser[envName];
                        let envOsValue = envOs[envName];
                        let envDefaultValue = envDefault[envName];
                        let envSourceValue = envSource[envName];
                        if (envUserValue === undefined) {
                            envUserValue = "NOT SET";
                        }
                        if (envOsValue === undefined) {
                            envOsValue = "NOT SET";
                        }
                        return (
                            <tr
                                key={envName}
                                style={{
                                    backgroundColor: index % 2 === 0 ? "" : "rgba(210, 210, 210, 1)"
                                }}>
                                <td>
                                    {envName}
                                </td>
                                <td style={{
                                    color: envSourceValue === "user" ? "rgba(255,0,0,1)" : "",
                                }}>
                                    <EnvValue value={envUserValue} />
                                </td>
                                <td style={{
                                    color: envSourceValue === "os" ? "rgba(255,0,0,1)" : "",
                                }}>
                                    <EnvValue value={envOsValue} />
                                </td>
                                <td style={{
                                    color: envSourceValue === "default" ? "rgba(255,0,0,1)" : "",
                                }}>
                                    <EnvValue value={envDefaultValue} />
                                </td>
                            </tr>
                        )
                    })}
                </tbody>
            </table>
        </div>
    )
};
