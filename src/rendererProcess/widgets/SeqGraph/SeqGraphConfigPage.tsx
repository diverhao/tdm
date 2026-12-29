import * as React from "react";
import { defaultFontSize, defaultFontFamily } from "../../../common/GlobalVariables";
import { ElementMacrosTable } from "../../helperWidgets/SharedElements/MacrosTable";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { Log } from "../../../common/Log";
import { findInCode } from "./findInCode";
import type { SeqGraph } from "./SeqGraph";
import type { type_seqRange } from "./SeqJavaScript";

/** The page of a Seq Graph with the emulation mode, the macros and the code of the program. */
export class SeqGraphConfigPage {
    private readonly mainWidget: SeqGraph;

    /** A graph link opens the editor first so that the selection can receive keyboard focus. */
    showDeclaration: (range: type_seqRange) => void = () => { };

    constructor(mainWidget: SeqGraph) {
        this.mainWidget = mainWidget;
    }

    _Element = ({ showConfigPage, setShowConfigPage }: { showConfigPage: boolean, setShowConfigPage: (show: boolean) => void }) => {
        const [seqContent, setSeqContent] = React.useState(this.mainWidget.getText()["seqContent"]);
        const [checked, setCheck] = React.useState(this.mainWidget.getEmulateMode());
        const textareaRef = React.useRef<HTMLTextAreaElement>(null);
        const [searchStr, setSearchStr] = React.useState("");

        const pending = React.useRef<type_seqRange | undefined>(undefined);

        const select = (textarea: HTMLTextAreaElement, match: type_seqRange) => {
            textarea.selectionStart = match.start;
            textarea.selectionEnd = match.end;
            textarea.focus();
            // Scroll to the matched text
            const lineHeight = parseInt(window.getComputedStyle(textarea).lineHeight || "20", 10);
            const linesBefore = textarea.value.slice(0, match.start).split("\n").length - 1;
            textarea.scrollTop = linesBefore * lineHeight;
        };

        this.showDeclaration = range => {
            pending.current = range;
            setShowConfigPage(true);
        };
        React.useLayoutEffect(() => {
            if (showConfigPage && pending.current && textareaRef.current) {
                select(textareaRef.current, pending.current);
                pending.current = undefined;
            }
        }, [showConfigPage]);

        return (
            <div inert={!showConfigPage} style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: showConfigPage === true ? "100%" : 0,
                height: showConfigPage === true ? "100%" : 0,
                border: "solid 0px black",
                boxSizing: "border-box",
                backgroundColor: "white",
                overflow: "auto",
                zIndex: 10001, // higher than peek page
            }}
                onMouseDown={(event) => {
                    event.stopPropagation();
                }}
            >
                <div style={{
                    display: "inline-flex",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    flexDirection: "column",
                    width: "100%",
                    height: "100%",
                }}>
                    <div
                        style={{
                            position: "relative",
                            paddingTop: 30,
                            width: "80%",
                            display: "inline-flex",
                            flexDirection: "row",
                            justifyContent: "flex-start",
                            alignItems: "flex-start",
                        }}>
                        Emulation mode:

                        <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                                this.mainWidget.setEmulateMode(!checked)
                                setCheck(!checked);
                            }}
                        />
                        <div style={{ color: "rgba(150, 150, 150, 1)", wordWrap: "normal", whiteSpace: "wrap", marginLeft: 10 }}>
                            The emulation mode is intended for viewing the seq graph states logic.
                            The code does not have to be compilable, but "state set", "state" and the "when" condition must be structually correct.
                        </div>

                    </div>
                    <div
                        style={{
                            position: "relative",
                            width: "80%",
                            display: "inline-flex",
                            flexDirection: "column",
                            maxHeight: "35%",
                            overflowY: "auto",
                            flexShrink: 0,
                            justifyContent: "flex-start",
                            alignItems: "center",
                        }}
                    >
                        <div style={{ width: "100%" }}>
                            <h2>Macros</h2>
                        </div>
                        <ElementMacrosTable
                            headlineName1={"Name"}
                            headlineName2={"Value"}
                            macrosData={this.mainWidget.getMacros().getArr()} // [string, string][]
                        ></ElementMacrosTable>
                    </div>

                    <div style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        width: "80%",
                        marginBottom: 20,
                        flex: 1,
                    }}>
                        <div style={{
                            display: "inline-flex",
                            flexDirection: "row",
                            alignItems: "center",
                            width: "100%",
                            justifyContent: "space-between",
                        }}>
                            <h2>
                                Sequencer
                            </h2>
                            <div style={{
                                display: "inline-flex",
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "flex-end",
                            }}>
                                {/* search box */}
                                <input
                                    type="text"
                                    style={{
                                        width: "100%",
                                        paddingTop: 1,
                                        paddingBottom: 1,
                                        paddingLeft: 3,
                                        paddingRight: 3,
                                        fontFamily: defaultFontFamily,
                                        fontSize: defaultFontSize,
                                        outline: "none",
                                        border: "solid 1px rgba(150, 150, 150, 1)",
                                        borderRadius: 0,
                                    }}
                                    value={searchStr}
                                    onChange={(event) => {
                                        setSearchStr(event.target.value);
                                    }}
                                    placeholder="Search"
                                />
                                {/* search button */}
                                <ElementRectangleButton
                                    marginLeft={10}
                                    handleClick={() => {
                                        const textarea = textareaRef.current;
                                        if (!textarea || searchStr === "") return;
                                        const match = findInCode(textarea.value, searchStr, textarea.selectionEnd);
                                        if (match) select(textarea, match);
                                        else Log.error("No match found for the given pattern.");
                                    }}
                                >
                                    Search
                                </ElementRectangleButton>
                            </div>
                        </div>
                        <textarea
                            ref={textareaRef}
                            style={{
                                padding: 10,
                                fontFamily: "Consolas,Monaco,'Andale Mono','Ubuntu Mono',monospace",
                                fontSize: defaultFontSize,
                                height: "100%",
                                lineHeight: 1.5,
                                outline: "none",
                                border: "solid 1px rgba(150, 150, 150, 1)",
                                resize: "none",
                            }}
                            draggable={false}
                            value={seqContent}
                            spellCheck={false}
                            onChange={(event) => {
                                event.preventDefault();
                                setSeqContent(event.target.value);
                                this.mainWidget.getText()["seqContent"] = event.target.value;
                            }}
                            onBlur={this.mainWidget.registerSeqContent}
                            onDragStart={(event) => {
                                event.preventDefault();
                            }}
                            onDrop={(event) => {
                                event.preventDefault();
                            }}
                        ></textarea>
                    </div>
                    <ElementRectangleButton
                        marginBottom={20}
                        handleClick={() => {
                            setShowConfigPage(false);
                        }}
                    >
                        OK
                    </ElementRectangleButton>
                </div>
            </div>
        )
    }
}
