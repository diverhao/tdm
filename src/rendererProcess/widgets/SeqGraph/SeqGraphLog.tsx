import * as React from "react";
import { copyText } from "../../global/copyText";
import { followMouse } from "../../global/followMouse";
import type { SeqGraph } from "./SeqGraph";

/** The log of the program, at the bottom of a Seq Graph. */
export class SeqGraphLog {
    private readonly mainWidget: SeqGraph;
    private stopResizing: () => void = () => { };

    /** Show or hide the lines. Defined while the log is on the screen, like update(). */
    setShowContent: (showContent: boolean) => void = () => { };

    /** The log has changed, draw it again. */
    update: () => void = () => { };

    constructor(mainWidget: SeqGraph) {
        this.mainWidget = mainWidget;
        // the widget can be removed while the title is dragged
        mainWidget.addCleanup(() => this.stopResizing());
    }

    /** Drag the title of the log to change its height. */
    handleMouseDownOnTitle = (downEvent: React.MouseEvent, height: number, setHeight: (height: number) => void) => {
        if (downEvent.button !== 0) {
            return;
        }
        this.stopResizing();
        this.stopResizing = followMouse(downEvent, (event: MouseEvent) => {
            // not event.movementY: in a zoomed window it is in screen pixels, not in the pixels of the log
            const newHeight = height + downEvent.clientY - event.clientY;
            setHeight(Math.min(window.innerHeight * 0.6, Math.max(40, newHeight)));
        }, () => { });
    }

    _Element = () => {
        const [, forceUpdate] = React.useState({});
        const [showContent, setShowContent] = React.useState(false);
        this.setShowContent = setShowContent;

        const [logHeight, setLogHeight] = React.useState(200);
        const showHideElementRef = React.useRef<HTMLDivElement>(null);
        const copyElementRef = React.useRef<HTMLDivElement>(null);

        this.update = () => {
            if (showContent) {
                forceUpdate({});
            }
        };
        const program = this.mainWidget.getSeqProgram();
        return (
            <div style={{
                position: "fixed",
                bottom: 0,
                width: "100%",
                backgroundColor: "rgba(255, 255, 255, 1)",
                display: "inline-flex",
                flexDirection: "column",
                userSelect: "text",
            }}
            onMouseDown={(event) => { event.stopPropagation() }}

            >
                <div style={{
                    width: "100%",
                    height: 20,
                    backgroundColor: "rgba(245, 245, 245, 1)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    cursor: showContent === true ? "ns-resize" : "default",
                    flexDirection: "row",
                }}
                    onMouseDown={(event) => {
                        // a hidden log has no height
                        if (showContent) {
                            this.handleMouseDownOnTitle(event, logHeight, setLogHeight);
                        }
                    }}
                >
                    <div
                        ref={copyElementRef}
                        style={{
                            userSelect: "none",
                            marginRight: 10,
                            cursor: "pointer",
                            paddingLeft: 5,
                            paddingRight: 5,
                            borderRadius: 2,
                        }}

                        onClick={() => {
                            void copyText(this.mainWidget.getSeqProgram().getLog().join("\n"));
                        }}
                        onMouseEnter={() => {
                            if (copyElementRef.current !== null) {
                                copyElementRef.current.style["backgroundColor"] = "rgba(150, 150, 150, 1)";
                            }
                        }}
                        onMouseLeave={() => {
                            if (copyElementRef.current !== null) {
                                copyElementRef.current.style["backgroundColor"] = "rgba(190, 190, 190, 0)";
                            }
                        }}
                    >
                        {showContent === true ? "Copy Log" : ""}
                    </div>
                    <div
                        ref={showHideElementRef}
                        style={{
                            userSelect: "none",
                            marginRight: 10,
                            cursor: "pointer",
                            paddingLeft: 5,
                            paddingRight: 5,
                            borderRadius: 2,
                        }}
                        onMouseDown={(event) => { event.stopPropagation() }}
                        onClick={() => {
                            if (showContent === true) {
                                setShowContent(false);
                            } else {
                                setShowContent(true);
                            }
                        }}
                        onMouseEnter={() => {
                            if (showHideElementRef.current !== null) {
                                showHideElementRef.current.style["backgroundColor"] = "rgba(150, 150, 150, 1)";
                            }
                        }}
                        onMouseLeave={() => {
                            if (showHideElementRef.current !== null) {
                                showHideElementRef.current.style["backgroundColor"] = "rgba(190, 190, 190, 0)";
                            }
                        }}
                    >
                        {showContent === true ? "Hide Log" : "Show Log"}
                    </div>

                </div>
                <div
                    style={{
                        display: showContent === true ? "inline-flex" : "none",
                        flexDirection: "column",
                        width: "100%",
                        height: logHeight,
                        boxSizing: "border-box",
                        fontFamily: "monospace",
                        paddingLeft: 10,
                        backgroundColor: "rgba(245, 245, 245, 1)",
                        overflowY: "auto",
                    }}
                >
                    {showContent === true ?
                        program.getLog().map((log: string, index: number) => {
                            // the newest line is the first one, count from the end so that a line keeps its key
                            return (
                                <div key={program.getLogLineCount() - index}>
                                    {log}
                                </div>
                            )
                        })
                        : null
                    }

                </div>
            </div>
        )
    }
}
