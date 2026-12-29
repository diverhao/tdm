import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { CalculatorSidebar } from "./CalculatorSidebar";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { Log } from "../../../common/Log";
import { copyText } from "../../global/copyText";
import { evaluateExpression } from "./evaluateExpression";
import { defaultCalculatorTdl, type_Calculator_tdl } from "../../../common/types/type_widget_tdl";

type type_Calculator_inputSetter = React.Dispatch<React.SetStateAction<string>>;
type type_Calculator_inputRef = React.RefObject<HTMLInputElement | null>;
type type_Calculator_actionContext = {
    setInputLine: type_Calculator_inputSetter;
    setHistoryLine: type_Calculator_inputSetter;
    inputElementRef: type_Calculator_inputRef;
};

type type_Calculator_keyAction = "copy" | "paste" | "backspace" | "clear" | "historyForward" | "historyBack" | "evaluate";
type type_Calculator_key = {
    label: string;
    displayText?: string;
    fontScale?: number;
    hidden?: boolean;
    onClick: (context: type_Calculator_actionContext) => void | Promise<void>;
};

type type_Calculator_keySpec = {
    label: string;
    displayText?: string;
    fontScale?: number;
    insert?: string;
    action?: type_Calculator_keyAction;
    hidden?: boolean;
};

const latex = (expression: string) => `latex://${expression}`;
const latexText = (text: string) => `latex://\\text{${text}}`;

const calculatorKeyRows: type_Calculator_keySpec[][] = [
    [
        { label: "sin", displayText: latex("\\sin"), insert: "sin(" },
        { label: "cos", displayText: latex("\\cos"), insert: "cos(" },
        { label: "tan", displayText: latex("\\tan"), insert: "tan(" },
        { label: "COPY", displayText: latexText("COPY"), fontScale: 0.78, action: "copy" },
        { label: "PASTE", displayText: latexText("PASTE"), fontScale: 0.72, action: "paste" },
        { label: "CE", displayText: latexText("CE"), action: "backspace" },
        { label: "AC", displayText: latexText("AC"), action: "clear" },
    ],
    [
        { label: "sinh", displayText: latex("\\sinh"), insert: "sinh(" },
        { label: "cosh", displayText: latex("\\cosh"), insert: "cosh(" },
        { label: "tanh", displayText: latex("\\tanh"), insert: "tanh(" },
        { label: "(", displayText: latex("("), insert: "(" },
        { label: ")", displayText: latex(")"), insert: ")" },
        { label: "FWD", displayText: latexText("FWD"), fontScale: 0.78, action: "historyForward" },
        { label: "BACK", displayText: latexText("BACK"), fontScale: 0.68, action: "historyBack" },
    ],
    [
        { label: "arcsin", displayText: latex("\\arcsin"), insert: "arcsin(" },
        { label: "arccos", displayText: latex("\\arccos"), insert: "arccos(" },
        { label: "arctan", displayText: latex("\\arctan"), insert: "arctan(" },
        { label: "7", displayText: latex("7"), insert: "7" },
        { label: "8", displayText: latex("8"), insert: "8" },
        { label: "9", displayText: latex("9"), insert: "9" },
        { label: "\u00F7", displayText: latex("\\div"), insert: "\u00F7" },
    ],
    [
        { label: "x!", displayText: latex("x!"), insert: "!" },
        { label: "^", displayText: "^", insert: "^" },
        { label: "sqrt", displayText: latex("\\sqrt{\\vphantom{1} \\quad }"), insert: "sqrt(" },
        { label: "4", displayText: latex("4"), insert: "4" },
        { label: "5", displayText: latex("5"), insert: "5" },
        { label: "6", displayText: latex("6"), insert: "6" },
        { label: "\u00D7", displayText: latex("\\times"), insert: "\u00D7" },
    ],
    [
        { label: "log10", displayText: latex("\\log_{10}"), insert: "log\u2081\u2080(" },
        { label: "log2", displayText: latex("\\log_{2}"), insert: "log\u2082(" },
        { label: "loge", displayText: latex("\\log_{\\mathrm{e}}"), insert: "log\u2091(" },
        { label: "1", displayText: latex("1"), insert: "1" },
        { label: "2", displayText: latex("2"), insert: "2" },
        { label: "3", displayText: latex("3"), insert: "3" },
        { label: "\u2212", displayText: latex("-"), insert: "\u2212" },
    ],
    [
        { label: "e", displayText: latex("\\mathrm{e}"), insert: "\u212F" },
        { label: "\u03C0", displayText: latex("\\pi"), insert: "\u03C0" },
        { label: "", hidden: true },
        { label: "0", displayText: latex("0"), insert: "0" },
        { label: ".", displayText: latex("."), insert: "." },
        { label: "=", displayText: latex("="), action: "evaluate" },
        { label: "+", displayText: latex("+"), insert: "+" },
    ],
];

export class Calculator extends BaseWidget {

    inputLineHistory: string[] = [];
    // 0 is the line that is being typed, 1 is the latest calculated line
    currentHistoryIndex = 0;
    // the line that was being typed when the user went back in the history
    private unfinishedInputLine = "";
    futureCursorPosition = -1;
    private readonly keyRows: type_Calculator_key[][];

    constructor(widgetTdl: type_Calculator_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");
        this.keyRows = calculatorKeyRows.map((row) => row.map((spec) => this.createKey(spec)));

        // Utility-window Calculator keeps numeric width/height and resizes with the window.
        this.registerUtilityWindowResizeCallback(() => {
            g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
            g_flushWidgets();
        });
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={this.getElementBodyRawStyle()}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {

        const allText = this.getAllText();
        const whiteSpace = allText.wrapWord ? "normal" : "pre";
        const justifyContent = allText.horizontalAlign;
        const alignItems = allText.verticalAlign;
        const isUtilityWindow = g_widgets1.getRoot().getDisplayWindowClient().getIsUtilityWindow();

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: "hidden",
                    whiteSpace: whiteSpace,
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    outline: "none",
                    borderRadius: isUtilityWindow ? 0 : 12,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementCalculator></this._ElementCalculator>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementCalculator = () => {
        const inputElementRef = React.useRef<HTMLInputElement>(null);
        const [inputLine, setInputLine] = React.useState("");
        const [historyLine, setHistoryLine] = React.useState("\u00A0");
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const isUtilityWindow = displayWindowClient.getIsUtilityWindow();
        const isCalculatorPage = displayWindowClient.getMainProcessMode() === "web" && isUtilityWindow;
        return (
            <div
                style={{
                    width: isCalculatorPage ? 500 : "100%",
                    height: isCalculatorPage ? 550 : "100%",
                    display: "inline-flex",
                    flexDirection: "column",
                    backgroundColor: "rgba(29, 30, 33, 1)",
                    padding: 10,
                    justifyContent: "center",
                    alignItems: "center",
                    borderRadius: isUtilityWindow ? 0 : 12,
                    overflow: "hidden",
                }}
            >
                <this._ElementLcd
                    inputLine={inputLine}
                    setInputLine={setInputLine}
                    historyLine={historyLine}
                    setHistoryLine={setHistoryLine}
                    inputElementRef={inputElementRef}
                ></this._ElementLcd>
                <this._ElementKeyPad
                    setInputLine={setInputLine}
                    setHistoryLine={setHistoryLine}
                    inputElementRef={inputElementRef}
                ></this._ElementKeyPad>
            </div>
        );
    };

    _ElementLcd = ({ inputLine, setInputLine, historyLine, setHistoryLine, inputElementRef }: {
        inputLine: string;
        setInputLine: type_Calculator_inputSetter;
        historyLine: string;
        setHistoryLine: type_Calculator_inputSetter;
        inputElementRef: type_Calculator_inputRef;
    }) => {
        const { historyFontSize, inputFontSize } = this.getCalculatorFontSizes();
        React.useLayoutEffect(() => {
            const input = inputElementRef.current;
            if (input !== null && this.futureCursorPosition !== -1) {
                input.setSelectionRange(this.futureCursorPosition, this.futureCursorPosition);
                this.futureCursorPosition = -1;
                // An unfocused input does not scroll to the cursor. Keypad edits there are always at the end.
                if (document.activeElement !== input) {
                    input.scrollLeft = input.scrollWidth;
                }
            }
        });
        return (
            <div
                style={{
                    height: "25%",
                    width: "100%",
                    backgroundColor: "rgba(29, 30, 33, 0)",
                    color: "rgba(255, 255, 255, 1)",
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    marginBottom: 10,
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        border: "solid rgba(150, 150, 150, 1) 1px",
                        borderRadius: 5,
                        width: "100%",
                        height: "100%",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        alignItems: "flex-end",
                    }}
                >
                    <div
                        style={{
                            width: "100%",
                            paddingLeft: 10,
                            paddingRight: 10,
                            display: "inline-flex",
                            justifyContent: "flex-end",
                            backgroundColor: "rgba(0,0,0,0)",
                            color: "rgba(150, 150, 150, 1)",
                            fontSize: historyFontSize,
                        }}
                    >
                        {historyLine}
                    </div>
                    <form
                        style={{
                            marginLeft: 10,
                            marginRight: 10,
                            marginBottom: 10,
                            width: "100%",
                        }}
                        onSubmit={(event) => {
                            event.preventDefault();
                            this.handleEvaluate({ setInputLine, setHistoryLine, inputElementRef });
                        }}
                    >
                        <input
                            ref={inputElementRef}
                            readOnly={g_widgets1.isEditing()}
                            style={{
                                backgroundColor: "rgba(0,255,0,0)",
                                border: "none",
                                outline: "none",
                                color: "rgba(255, 255, 255, 1)",
                                textAlign: "right",
                                width: "100%",
                                fontSize: inputFontSize,
                                textIndent: 5,
                                overflowY: "visible",
                                cursor: "default", // do not change to text style
                                caretColor: "rgba(255,255,255,1)",
                            }}
                            onChange={(event) => {
                                if (!g_widgets1.isEditing()) {
                                    setInputLine(event.target.value);
                                }
                            }}
                            onFocus={(event) => {
                                event.preventDefault();
                                if (!g_widgets1.isEditing() && inputElementRef.current !== null) {
                                    inputElementRef.current.style["color"] = "rgba(0,255,0,1)";
                                }
                            }}
                            onBlur={(event) => {
                                event.preventDefault();
                                if (!g_widgets1.isEditing() && inputElementRef.current !== null) {
                                    inputElementRef.current.style["color"] = "rgba(255,255,255,1)";
                                }
                            }}
                            value={inputLine}
                        ></input>
                    </form>
                </div>
            </div>
        );
    };

    // the keys do not depend on the input line, do not draw them again for each character
    _ElementKeyPadRaw = ({ setInputLine, setHistoryLine, inputElementRef }: {
        setInputLine: type_Calculator_inputSetter;
        setHistoryLine: type_Calculator_inputSetter;
        inputElementRef: type_Calculator_inputRef;
    }) => {
        const context = { setInputLine, setHistoryLine, inputElementRef };
        return (
            <div
                style={{
                    height: "60%",
                    width: "100%",
                    bottom: 0,
                    left: 0,
                    backgroundColor: "rgba(29, 30, 34, 1)",
                    color: "rgba(255, 255, 0, 1)",
                    fontSize: 15,
                    display: "inline-flex",
                    justifyContent: "space-around",
                    alignItems: "center",
                    marginTop: 2,
                    marginBottom: 10,
                    columnGap: 10,
                    rowGap: 3,
                    flexWrap: "wrap",
                }}
            >
                {this.keyRows.map((row, rowIndex) => (
                    <div
                        key={`row-${rowIndex}`}
                        style={{
                            width: "100%",
                            height: "15%",
                            padding: 0,
                            margin: 0,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                        }}
                    >
                        {row.map((key, keyIndex) => (
                            <this._ElementKey
                                key={`${rowIndex}-${keyIndex}`}
                                label={key.label}
                                displayText={key.displayText}
                                fontScale={key.fontScale}
                                hidden={key.hidden}
                                onClick={() => {
                                    void key.onClick(context);
                                }}
                            ></this._ElementKey>
                        ))}
                    </div>
                ))}
            </div>
        );
    };

    _ElementKeyPad = React.memo(this._ElementKeyPadRaw);

    _ElementKey = ({ label, displayText, fontScale = 1, hidden = false, onClick }: {
        label: string;
        displayText?: string;
        fontScale?: number;
        hidden?: boolean;
        onClick: () => void;
    }) => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        const [fontSize, setFontSize] = React.useState(18);

        React.useEffect(() => {
            const element = elementRef.current;
            if (element === null || hidden) {
                return;
            }

            const updateFontSize = () => {
                const width = Math.max(element.clientWidth, 1);
                const height = Math.max(element.clientHeight, 1);
                const labelLength = Math.max(label.length, 1);
                const widthLimitedSize = width / Math.max(labelLength * 0.7, 1);
                const heightLimitedSize = height * 0.5;
                const baseFontSize = this.clamp(Math.min(widthLimitedSize, heightLimitedSize), 10, 28);
                setFontSize(Math.round(this.clamp(baseFontSize * fontScale, 10, 28)));
            };

            updateFontSize();

            const observer = new ResizeObserver(() => {
                updateFontSize();
            });
            observer.observe(element);

            return () => {
                observer.disconnect();
            };
        }, [displayText, fontScale, hidden, label]);

        const content = React.useMemo(() => hidden ? null : this.expandText(displayText ?? label), [displayText, hidden, label]);
        const canPress = () => !hidden && !g_widgets1.isEditing() && elementRef.current !== null;

        return (
            <div
                ref={elementRef}
                style={{
                    width: "13%",
                    height: "100%",
                    backgroundColor: "rgba(84, 88, 93, 1)",
                    color: "rgba(229, 231, 234, 1)",
                    fontSize: fontSize,
                    borderRadius: 4,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    // a hidden key only takes the space
                    opacity: hidden ? 0 : undefined,
                }}
                onMouseEnter={() => {
                    if (canPress()) {
                        elementRef.current!.style["backgroundColor"] = "rgba(100, 101, 106, 1)";
                    }
                }}
                onMouseLeave={() => {
                    if (canPress()) {
                        elementRef.current!.style["backgroundColor"] = "rgba(84, 88, 93, 1)";
                        elementRef.current!.style["opacity"] = "1";
                    }
                }}
                onMouseDown={(event) => {
                    if (canPress()) {
                        // keep the focus and the selection in the input box
                        event.preventDefault();
                        elementRef.current!.style["opacity"] = "0.5";
                    }
                }}
                onMouseUp={(event) => {
                    if (canPress()) {
                        event.preventDefault();
                        elementRef.current!.style["opacity"] = "1";
                    }
                }}
                onClick={onClick}
            >
                {content}
            </div>
        );
    };

    // ---------------- helpers -------------------

    private createKey = (spec: type_Calculator_keySpec): type_Calculator_key => {
        if (spec.hidden) {
            return {
                label: spec.label,
                hidden: true,
                onClick: () => { },
            };
        }

        if (spec.insert !== undefined) {
            const insertText = spec.insert;
            return {
                label: spec.label,
                displayText: spec.displayText,
                fontScale: spec.fontScale,
                onClick: ({ setInputLine, inputElementRef }) => {
                    this.insertText(insertText, setInputLine, inputElementRef);
                },
            };
        }

        return {
            label: spec.label,
            displayText: spec.displayText,
            fontScale: spec.fontScale,
            onClick: (context) => {
                return this.handleKeyAction(spec.action!, context);
            },
        };
    };

    private clamp = (value: number, min: number, max: number) => {
        return Math.max(min, Math.min(max, value));
    };

    private getCalculatorFontSizes = () => {
        const style = this.getAllStyle();
        const width = typeof style.width === "number" ? style.width : 500;
        const height = typeof style.height === "number" ? style.height : 500;
        const safeWidth = Math.max(width, 180);
        const safeHeight = Math.max(height, 220);

        return {
            historyFontSize: Math.round(this.clamp(Math.min(safeWidth * 0.04, safeHeight * 0.04), 12, 24)),
            inputFontSize: Math.round(this.clamp(Math.min(safeWidth * 0.06, safeHeight * 0.07), 16, 40)),
        };
    };

    /** The start and the end of the selected text. They are the same if there is only the cursor. */
    private getSelectedRange = (inputElement: HTMLInputElement): [number, number] => {
        const end = inputElement.value.length;
        return document.activeElement === inputElement
            ? [inputElement.selectionStart ?? end, inputElement.selectionEnd ?? end]
            : [end, end];
    };

    /** Put the text in the place of a part of the input line, and the cursor behind the text. */
    private replaceInput = (text: string, start: number, end: number, setInputLine: type_Calculator_inputSetter, inputElement: HTMLInputElement) => {
        const oldValue = inputElement.value;
        const newValue = `${oldValue.slice(0, start)}${text}${oldValue.slice(end)}`;
        const cursorPosition = start + text.length;
        if (newValue === oldValue) {
            // there is no redraw that could move the cursor
            inputElement.setSelectionRange(cursorPosition, cursorPosition);
        } else {
            this.futureCursorPosition = cursorPosition;
            setInputLine(newValue);
        }
    };

    /** The text takes the place of the selected text. */
    private insertText = (text: string, setInputLine: type_Calculator_inputSetter, inputElementRef: type_Calculator_inputRef) => {
        const inputElement = inputElementRef.current;
        if (g_widgets1.isEditing() || inputElement === null) {
            return;
        }
        const [start, end] = this.getSelectedRange(inputElement);
        this.replaceInput(text, start, end, setInputLine, inputElement);
    };

    private handleKeyAction = async (action: type_Calculator_keyAction, context: type_Calculator_actionContext) => {
        switch (action) {
            case "copy":
                this.handleCopy(context.inputElementRef);
                return;
            case "paste":
                await this.handlePaste(context.setInputLine, context.inputElementRef);
                return;
            case "backspace":
                this.handleBackspace(context.setInputLine, context.inputElementRef);
                return;
            case "clear":
                this.handleClear(context.setInputLine, context.inputElementRef);
                return;
            case "historyForward":
                this.moveHistory(-1, context.setInputLine, context.inputElementRef);
                return;
            case "historyBack":
                this.moveHistory(1, context.setInputLine, context.inputElementRef);
                return;
            case "evaluate":
                this.handleEvaluate(context);
                return;
        }
    };

    private handleCopy = (inputElementRef: type_Calculator_inputRef) => {
        if (g_widgets1.isEditing() || inputElementRef.current === null) {
            return;
        }
        void copyText(inputElementRef.current.value);
    };

    private handlePaste = async (setInputLine: type_Calculator_inputSetter, inputElementRef: type_Calculator_inputRef) => {
        const inputElement = inputElementRef.current;
        if (g_widgets1.isEditing() || inputElement === null) {
            return;
        }

        const { value, selectionStart, selectionEnd } = inputElement;
        const focus = document.activeElement;
        try {
            // the input box has one line only, a copied line or table cell often ends with a line break
            const text = (await navigator.clipboard.readText()).replace(/[\r\n]+/g, "");
            // The browser may have asked for permission while the user moved to a different selection or field.
            if (text !== "" && inputElementRef.current === inputElement && document.activeElement === focus
                && inputElement.value === value && inputElement.selectionStart === selectionStart && inputElement.selectionEnd === selectionEnd) {
                this.insertText(text, setInputLine, inputElementRef);
            }
        } catch (e) {
            Log.error("Failed to paste from the clipboard:", e);
        }
    };

    /** Delete the selected text, or the character before the cursor. */
    private handleBackspace = (setInputLine: type_Calculator_inputSetter, inputElementRef: type_Calculator_inputRef) => {
        const inputElement = inputElementRef.current;
        if (g_widgets1.isEditing() || inputElement === null) {
            return;
        }
        const [start, end] = this.getSelectedRange(inputElement);
        this.replaceInput("", start === end ? Math.max(start - 1, 0) : start, end, setInputLine, inputElement);
    };

    private handleClear = (setInputLine: type_Calculator_inputSetter, inputElementRef: type_Calculator_inputRef) => {
        const inputElement = inputElementRef.current;
        if (g_widgets1.isEditing() || inputElement === null) {
            return;
        }
        this.replaceInput("", 0, inputElement.value.length, setInputLine, inputElement);
        this.currentHistoryIndex = 0;
        this.unfinishedInputLine = "";
        inputElement.blur();
    };

    private moveHistory = (delta: 1 | -1, setInputLine: type_Calculator_inputSetter, inputElementRef: type_Calculator_inputRef) => {
        const inputElement = inputElementRef.current;
        if (g_widgets1.isEditing() || inputElement === null) {
            return;
        }

        const nextHistoryIndex = this.currentHistoryIndex + delta;
        if (nextHistoryIndex < 0 || nextHistoryIndex > this.inputLineHistory.length) {
            return;
        }
        if (nextHistoryIndex === 0) {
            this.currentHistoryIndex = 0;
            setInputLine(this.unfinishedInputLine);
            return;
        }
        if (this.currentHistoryIndex === 0) {
            this.unfinishedInputLine = inputElement.value;
        }

        this.currentHistoryIndex = nextHistoryIndex;
        const historyValue = this.inputLineHistory[this.inputLineHistory.length - this.currentHistoryIndex];
        if (historyValue !== undefined) {
            setInputLine(historyValue);
        }
    };

    private handleEvaluate = ({ setInputLine, setHistoryLine, inputElementRef }: type_Calculator_actionContext) => {
        const inputElement = inputElementRef.current;
        if (g_widgets1.isEditing() || inputElement === null) {
            return;
        }

        const inputLine = inputElement.value;
        setHistoryLine(inputLine);
        this.inputLineHistory.push(inputLine);
        this.currentHistoryIndex = 0;
        try {
            setInputLine(`${evaluateExpression(inputLine)}`);
        } catch (e) {
            Log.error(e);
            setInputLine("Error");
        }
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Calculator_tdl => {
        const defaultTdl: type_Calculator_tdl = structuredClone(defaultCalculatorTdl);
        defaultTdl["widgetKey"] = GlobalMethods.generateWidgetKey(defaultTdl["type"]);
        return defaultTdl;
    };

    generateDefaultTdl: () => any = Calculator.generateDefaultTdl;

    static generateWidgetTdl = (_utilityOptions: Record<string, any>): type_Calculator_tdl => {
        return this.generateDefaultTdl();
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new CalculatorSidebar(this);
        }
    }
}
