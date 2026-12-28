import ReactDOM from "react-dom/client";
import * as React from "react";
import { defaultFontSize, defaultFontStyle, defaultFontWeight } from "../../../common/GlobalVariables";
import { ElementRectangleButton } from "../SharedElements/RectangleButton";
import { Log } from "../../../common/Log";
import { type_DialogInputBox, type_DialogMessageBox, type_DialogMessageBoxButton } from "../../../common/types/IpcEventArgType";
import { PromptInputBoxHandlers } from "./PromptInputBoxHandlers";
import { getBasePath, liquidGlassStyle } from "../../global/GlobalVariables";

type type_InputBox = {
    text: string,
    defaultContent: string,
}

/** What each kind of prompt shows */
type type_prompts = {
    "about-tdm": { info: Record<string, string[]> },
    "dialog-message-box": type_DialogMessageBox,
    "dialog-input-box": type_DialogInputBox,
}

/**
 * Customized prompt for all modes. The electron.js does not support native prompt. <br>
 *
 * Each window has one such class. It shows one prompt at a time, a new one replaces the present one.
 */
export abstract class Prompt {
    private readonly _id = "element-prompt";
    private readonly _elements: { [T in keyof type_prompts]: (props: { info: type_prompts[T] }) => React.JSX.Element };
    private readonly _promptInputBoxHandlers = new PromptInputBoxHandlers(this);
    private _reactRoot: ReactDOM.Root | undefined = undefined;
    // for the present prompt
    private _onDismiss: (() => void) | undefined = undefined;
    // whether the present prompt asks the operator to confirm what a control of the display does
    private _isConfirmation = false;
    // what to show when there is no prompt any more
    private _showNext: (() => void) | undefined = undefined;

    constructor() {
        this._elements = {
            // it has special format, cannot be used by dialog-message-box
            "about-tdm": this._ElementAboutTdm,
            "dialog-message-box": this._ElementDialogMessageBox,
            "dialog-input-box": this._ElementDialogInputBox,
        };
        // before the elements of the page get the key
        window.addEventListener("keydown", this.handleKeyDown, true);
    }

    // ------------------------ show and remove ----------------------------

    /**
     * Show a prompt.
     *
     * @param info its contents. The optional `onDismiss` is called when the prompt goes away without one of its
     *             buttons: with the Esc key, or because another prompt replaces it.
     */
    createElement = <T extends keyof type_prompts>(name: T, info: type_prompts[T] & { onDismiss?: () => void }) => {

        this.removeElement();
        this._onDismiss = info.onDismiss;
        this._isConfirmation = "command" in info && info.command?.startsWith("write-pv-confirmation") === true;

        // transparent backdrop, it covers what the window shows also when the page is scrolled
        const newElement = document.createElement('div');
        newElement.id = this._id;

        newElement.style.position = "fixed";
        newElement.style.left = "0px";
        newElement.style.top = "0px";
        newElement.style.width = "100%";
        newElement.style.height = "100%";
        newElement.style.display = "inline-flex";
        newElement.style.alignItems = "flex-start";
        newElement.style.justifyContent = "center";

        // let the wrapper div include the contents
        this._reactRoot = ReactDOM.createRoot(newElement);
        this._reactRoot.render(React.createElement(this._elements[name], { info }));
        // append wrapper element
        document.body.appendChild(newElement);
    }

    /**
     * Ask for a text with an input box and 2 buttons.
     *
     * @returns the text, or `undefined` if the user cancels or if the box goes away without an answer
     */
    showInputBox = ({ text, defaultContent }: type_InputBox): Promise<string | undefined> => {
        return new Promise(resolve => {
            this.createElement("dialog-input-box", {
                command: "",
                humanReadableMessages: [text],
                defaultInputText: defaultContent,
                buttons: [
                    { text: "OK", handleClick: resolve },
                    { text: "Cancel", handleClick: () => resolve(undefined) },
                ],
                onDismiss: () => resolve(undefined),
            });
        });
    }

    /**
     * Remove the prompt, if there is one. The user has not used one of its buttons.
     */
    removeElement = () => {
        const onDismiss = this._onDismiss;
        this.closeElement();
        onDismiss?.();
    }

    /** The control whose action must be confirmed goes away together with its display. */
    removeConfirmation = () => {
        if (this._isConfirmation) {
            this.removeElement();
        }
    }

    isOpen = (): boolean => {
        return this._reactRoot !== undefined;
    }

    /** Show something when the present prompt is closed, and no other one has taken its place. */
    setNext = (showNext: (() => void) | undefined) => {
        this._showNext = showNext;
    }

    private showNextPrompt = () => {
        if (!this.isOpen()) {
            const showNext = this._showNext;
            this._showNext = undefined;
            showNext?.();
        }
    }

    private closeElement = () => {
        this._onDismiss = undefined;
        this._isConfirmation = false;
        document.getElementById(this._id)?.remove();

        const reactRoot = this._reactRoot;
        this._reactRoot = undefined;
        if (reactRoot !== undefined) {
            // the button that closes the prompt belongs to this root, so its event must end first
            setTimeout(() => {
                reactRoot.unmount();
                // the button may have opened another prompt
                this.showNextPrompt();
            }, 0);
        }
    }

    /**
     * The prompt covers the page, but the focus stays where it is, for example in an input box that would write its text
     * to a PV upon Enter. Such an element does not get the keys until the prompt is closed.
     */
    private handleKeyDown = (event: KeyboardEvent) => {
        if (!this.isOpen()) {
            return;
        }
        const { key, target } = event;
        const isBehind = target instanceof HTMLElement && target !== document.body
            && document.getElementById(this._id)?.contains(target) === false;
        if (key === "Escape" || key === "Esc") {
            this.removeElement();
        }
        if (isBehind) {
            event.stopPropagation();
        }
        if (key === "Tab" && !isBehind) {
            this.moveFocus(event.shiftKey);
        }
        // The Tab key would move the focus to the page. Shortcuts of the browser, such as copy and reload, still work.
        if (key === "Tab" || (isBehind && !event.ctrlKey && !event.metaKey && !/^F\d+$/.test(key))) {
            event.preventDefault();
        }
    }

    /**
     * From the input box to the buttons and back again, so that the prompt can be answered without the mouse.
     *
     * A question without an input box has no focus and gets none: an operator who types one value after the other presses Tab
     * and Enter before the question about the first write is read. This must not confirm it.
     */
    private moveFocus = (backwards: boolean) => {
        const elements = [...document.getElementById(this._id)?.querySelectorAll<HTMLElement>("input, [tabindex]") ?? []];
        const index = elements.findIndex(element => element === document.activeElement);
        if (index !== -1) {
            elements.at(backwards ? index - 1 : (index + 1) % elements.length)?.focus();
        }
    }

    // ------------------------ getters -----------------------------------

    getPromptInputBoxHandlers = () => {
        return this._promptInputBoxHandlers;
    }

    getId = () => {
        return this._id;
    }

    // --------------------------- general elements -----------------------

    abstract getBackgroundStyle: () => typeof liquidGlassStyle;

    _ElementTdmLogo = ({ width, height }: { width: number, height: number }) => {
        return (
            <img style={{
                width: width,
                height: height,
                filter: "brightness(0) invert(1)",
            }}
                src={`${getBasePath()}/webpack/resources/webpages/icon-linux.svg`}
            >
            </img>
        )
    }

    _ElementBackground = ({ children }: { children?: React.ReactNode }) => {
        return (<div
            style={{
                width: "80%",
                borderRadius: 4,
                display: "inline-flex",
                justifyContent: "flex-start",
                alignItems: "center",
                flexDirection: "column",
                // the buttons must be within reach also in a small window or below a long message
                maxHeight: "calc(100% - 60px)",
                overflowX: "hidden",
                overflowY: "auto",
                animation: "fadeIn 5s",
                padding: 10,
                fontSize: defaultFontSize,
                fontStyle: defaultFontStyle,
                fontWeight: defaultFontWeight,
                position: "fixed",
                margin: 20,
                ...this.getBackgroundStyle()
            }}
        >
            {children}
        </div >)
    }

    _ElementInput = ({ type = "text", autoFocus, value, handleChange }: { type?: "text" | "password"; autoFocus?: boolean; value?: string; handleChange?: (event: React.ChangeEvent<HTMLInputElement>) => void }) => {
        return (
            <input
                style={{
                    width: "100%",
                    margin: 5,
                    border: "solid 1px rgba(0, 80, 200, 1)",
                    borderRadius: 0,
                    outline: "none",
                    color: "rgba(20, 20, 20, 1)",
                    backgroundColor: "rgba(250, 250, 250, 1)",
                    padding: 5,
                    fontFamily: "Courier Prime",
                    fontSize: 16
                }}
                spellCheck={false}
                autoFocus={autoFocus}
                onChange={handleChange}
                value={value}
                type={type}
            >
            </input>
        )
    }

    /**
     * The row of buttons. Each button closes the prompt and then calls its function, if it has one. <br>
     *
     * Without any button there is one OK button.
     */
    _ElementButtons = ({ buttons = [], inputText }: { buttons?: type_DialogMessageBoxButton[], inputText?: string }) => {
        const shownButtons: type_DialogMessageBoxButton[] = buttons.length === 0 ? [{ text: "OK" }] : buttons;
        return (
            <div style={{
                display: "inline-flex",
                width: "100%",
                flexDirection: 'row',
                justifyContent: "center",
                margin: 5,
                userSelect: "none",
            }}>
                {shownButtons.map(({ text, handleClick }) => {
                    return <ElementRectangleButton
                        key={text}
                        tabIndex={0}
                        additionalStyle={{
                            marginLeft: 5,
                            marginRight: 5,
                        }}
                        handleClick={(event: React.MouseEvent) => {
                            event.preventDefault();
                            this.closeElement();
                            handleClick?.(inputText);
                        }}
                    >
                        {text}
                    </ElementRectangleButton>
                })}
            </div>
        )
    }

    /** Each message has its own line. */
    _ElementMessages = ({ messages }: { messages: string[] }) => {
        return (
            <div style={{
                display: "inline-flex",
                flexDirection: "column",
            }}>
                {messages.map((message: string, index: number) => {
                    // A message that is longer than the window needs several lines. It can have a value without a space, and the
                    // number of spaces in a value matters.
                    return <div key={index} style={{ minHeight: 20, display: "inline-flex", justifyContent: 'center', alignItems: "center", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{message}</div>
                })}
            </div>
        )
    }

    // ---------------------------- prompts ------------------------------

    _ElementAboutTdm = ({ info: { info } }: { info: type_prompts["about-tdm"] }) => {
        return (<this._ElementBackground>
            <div style={{
                display: "inline-flex",
                justifyContent: "center",
            }}>
                <this._ElementTdmLogo width={50} height={50}></this._ElementTdmLogo>
            </div>
            <h2>TDM</h2>
            <div style={{
                display: "inline-flex",
                justifyContent: "center",
                flexDirection: "column",
                width: "90%"
            }}>
                {Object.keys(info).map((key: string) => {
                    const values = info[key];
                    return <div key={key} style={{
                        width: "100%",
                        display: "inline-flex",
                        flexDirection: "column",
                    }}>
                        <div style={{
                            width: "100%",
                            display: "inline-flex",
                            flexDirection: "row",
                            margin: 3,
                        }}>
                            <div style={{ width: "48%", display: "inline-flex", justifyContent: "flex-end" }}>
                                {key}:
                            </div>
                            <div style={{ width: "2%" }}>
                                &nbsp;
                            </div>
                            <div style={{ width: "48%", display: "inline-flex", flexDirection: "column" }}>
                                {values.map((value: string, valueIndex: number) => {
                                    return <div key={valueIndex}>{value}</div>
                                })}
                            </div>
                        </div>
                    </div>
                })}
            </div>
            <div style={{
                display: "inline-flex",
                width: "100%",
                flexDirection: 'row',
                justifyContent: "center",
                margin: 15,
                userSelect: "none",
            }}>
                <ElementRectangleButton
                    handleClick={async (event: React.MouseEvent) => {
                        event.preventDefault();
                        // first, there may be another prompt when the text is copied
                        this.removeElement();
                        try {
                            await navigator.clipboard.writeText(JSON.stringify(info, null, 4));
                        } catch (e) {
                            Log.error(e);
                        }
                    }}
                >
                    Copy
                </ElementRectangleButton>
                &nbsp; &nbsp; &nbsp; &nbsp;
                <ElementRectangleButton
                    handleClick={(event: React.MouseEvent) => {
                        event.preventDefault();
                        this.removeElement();
                    }}
                >
                    OK
                </ElementRectangleButton>
            </div>
        </this._ElementBackground>)

    }

    /**
     * emulate the dialog.showMessageBox() in electron.js
     *
     * there are one or more selects: OK, Cancel, Open Anyway, Quit, ...
     *
     * a button without a callback is simply an acknowledgement button
     */
    _ElementDialogMessageBox = ({ info }: { info: type_DialogMessageBox }) => {
        const { messageType, humanReadableMessages, rawMessages, buttons } = info;

        return (<this._ElementBackground>
            {/* header */}
            <div>
                <this._ElementTdmLogo width={50} height={50}></this._ElementTdmLogo>
            </div>
            <div style={{
                fontSize: 30,
                color: "rgba(150, 150, 150, 1)",
                display: "inline-flex",
                justifyContent: "center",
                alignItems: "center",
                height: 50,
            }}>
                <span
                    style={{
                        color: messageType === "error" ? "red" : messageType === "warning" ? "orange" : "rgba(150,150,150,1)",
                    }}
                >
                    {messageType.toUpperCase()}
                </span>
            </div>
            <this._ElementMessages messages={humanReadableMessages}></this._ElementMessages>
            &nbsp;
            {/* computer generated info */}
            <this._ElementMessages messages={rawMessages}></this._ElementMessages>
            &nbsp;
            <this._ElementButtons buttons={buttons}></this._ElementButtons>
        </this._ElementBackground>)
    }

    /** The buttons get the text of the input box. */
    _ElementDialogInputBox = ({ info }: { info: type_DialogInputBox }) => {
        const { command, humanReadableMessages, defaultInputText, buttons } = info;
        const [inputText, setInputText] = React.useState(defaultInputText);

        return (<this._ElementBackground>
            {/* header */}
            <div>
                <this._ElementTdmLogo width={50} height={50}></this._ElementTdmLogo>
            </div>
            <this._ElementMessages messages={humanReadableMessages}></this._ElementMessages>
            &nbsp;
            <div style={{
                display: "inline-flex",
                flexDirection: "column",
                width: "70%",
            }}>
                <form
                    style={{
                        width: "100%",
                    }}
                    onSubmit={(event) => { event.preventDefault() }}>
                    <this._ElementInput
                        type={command === "write-pv-confirmation-with-password" ? "password" : "text"}
                        value={inputText}
                        handleChange={(event) => {
                            setInputText(event.target.value);
                        }}
                        autoFocus={true}
                    >
                    </this._ElementInput>
                </form>
            </div>
            <this._ElementButtons buttons={buttons} inputText={inputText}></this._ElementButtons>
        </this._ElementBackground>)
    }
}
