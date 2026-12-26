import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { type_process_info } from "../../../common/types/IpcEventArgType";

/** The picture of a window: a click brings the window to the front, the middle mouse button closes it. */
const Thumbnail = ({ displayWindowId, imageBase64, visible, type, onClose }: {
    displayWindowId: string;
    imageBase64: string;
    visible: string;
    type: string;
    onClose: (displayWindowId: string) => void;
}) => {
    const elementRef = React.useRef<HTMLDivElement>(null);
    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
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
                if (visible === "Yes") {
                    event.preventDefault();
                    if (event.button === 0) {
                        if (type === "Display Window") {
                            displayWindowClient.getIpcManager().sendFromRendererProcess("focus-window", { displayWindowId: displayWindowId });
                        }
                        else if (type === "Main Window") {
                            displayWindowClient.getIpcManager().sendFromRendererProcess("bring-up-main-window", {});
                        }
                    }
                }
            }}
            // mid click, onClick is only for left button
            onAuxClick={(event: React.MouseEvent) => {
                if (visible === "Yes") {
                    event.preventDefault();
                    if (event.button === 1) {
                        displayWindowClient.getIpcManager().sendFromRendererProcess("close-window", { displayWindowId: displayWindowId });
                        onClose(displayWindowId);
                    }
                }
            }}
            onMouseEnter={() => {
                if (visible === "Yes") {
                    if (elementRef.current !== null) {
                        elementRef.current["style"]["outline"] = "solid 2px rgba(150,150,150,1)";
                        elementRef.current["style"]["cursor"] = "pointer";
                    }
                }
            }}
            onMouseLeave={() => {
                if (visible === "Yes") {
                    if (elementRef.current !== null) {
                        elementRef.current["style"]["outline"] = "none";
                        elementRef.current["style"]["cursor"] = "default";
                    }
                }
            }}
        >
            {imageBase64 === "" ? null :
                <img style={{ width: "100%", height: "100%", objectFit: "contain" }} src={imageBase64}></img>
            }
        </div>
    );
};

/**
 * The page with the windows and processes of this TDM.
 *
 * @param onClose called after a window was told to close
 */
export const ProcessesPage = ({ show, processesInfo, onClose }: {
    show: boolean;
    processesInfo: type_process_info[];
    onClose: (displayWindowId: string) => void;
}) => {
    return (<div
        style={{
            width: "100%",
            display: show ? "inline-flex" : "none",
            flexDirection: "column",
        }}
    >
        {processesInfo.map((processInfo, index: number) => {
            return (
                <div style={{
                    width: "100%",
                    display: "inline-flex",
                    flexDirection: "column",
                }}
                    key={`${processInfo["Window ID"]}-${index}`}
                >
                    <div><hr></hr></div>
                    <div style={{
                        width: "100%",
                        display: "inline-flex",
                        flexDirection: "row",
                    }}>
                        {/* thumbnail */}
                        <div style={{
                            width: "29%",
                            display: "inline-flex",
                            justifyContent: "center",
                            alignItems: "center",
                        }}>
                            <Thumbnail
                                displayWindowId={processInfo["Window ID"]}
                                imageBase64={processInfo["Thumbnail"]}
                                visible={processInfo["Visible"]}
                                type={processInfo["Type"]}
                                onClose={onClose}
                            >
                            </Thumbnail>
                        </div>
                        <div style={{
                            display: "inline-flex",
                            width: "1%",
                        }}></div>
                        {/* table */}
                        <div style={{
                            width: "70%",
                            display: "inline-flex",
                            flexDirection: "column",
                            justifyContent: "center",
                            alignItems: "center",
                        }}>
                            {Object.keys(processInfo).map((propertyName: string, index: number) => {
                                const propertyValue = processInfo[propertyName as keyof type_process_info];
                                // each line
                                if (propertyName === "Thumbnail") {
                                    return null;
                                }
                                else {
                                    return (
                                        <div key={propertyName} style={{
                                            width: "100%",
                                            display: "inline-flex",
                                            flexDirection: "row",
                                            backgroundColor: index % 2 === 0 ? "rgba(200, 200, 200, 1)" : "rgba(255, 255, 255,1)",
                                        }}>
                                            <div style={{
                                                width: "45%",
                                                display: "inline-flex",
                                                justifyContent: "flex-end",
                                                alignItems: "flex-end",
                                            }}>
                                                {propertyName}
                                            </div>
                                            <div style={{
                                                display: "inline-flex",
                                                width: "3%",
                                            }}>
                                                &nbsp;
                                            </div>
                                            <div style={{
                                                display: "inline-flex",
                                                width: "45%",
                                            }}>
                                                {propertyValue}
                                            </div>
                                        </div>
                                    )
                                }
                            })}
                        </div>
                    </div>
                </div>
            )
        })}
    </div>)
};
