import ReactDOM from "react-dom/client";
import * as React from "react";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { g_widgets1, liquidGlassStyle, liquidGlassStyleDark } from "../../global/GlobalVariables";
import { defaultFontSize, defaultMonoFontFamily } from "../../../common/GlobalVariables";
import { rgbaStrToRgbaArray } from "../../../common/GlobalMethods";
import { useChannelNameHint } from "../../helperWidgets/ChannelNameHint/useChannelNameHint";

/**
 * Asks for one text in an input that covers most of the window. A window shows at most one of them.
 */
export class SidebarLargeInput {
    /**
     * Closes the input that is shown now, it may belong to another object of this class
     */
    private static closeShownInput: (() => void) | undefined = undefined;

    value: string = "";
    setValue: any;
    readableText: string = "";
    title: string = ""
    updater: any = undefined;

    readonly id: string = "sidebar-large-input";

    // ------------------------- open and close -------------------------

    static isOpen = (): boolean => {
        return SidebarLargeInput.closeShownInput !== undefined;
    }

    createElement = (
        value: string,
        setValue: any,
        readableText: string,
        updater: any,
        hitEnterAsOK: boolean = false,
    ) => {
        this.removeElement();
        this.setValue = setValue;
        this.value = value;
        this.readableText = readableText;
        this.updater = updater;

        this.showElement(<this._Element hitEnterAsOK={hitEnterAsOK} ></this._Element>);
    }

    createTextareaElement = (value: string, title: string, readableText: string, updater: any) => {
        this.removeElement();

        this.title = title;
        this.value = value;
        this.readableText = readableText;
        this.updater = updater;

        this.showElement(<this._ElementTextarea></this._ElementTextarea>);
    }

    private showElement = (element: React.JSX.Element) => {
        // transparent backdrop, it covers what the window shows also when the page is scrolled
        const backdrop = document.createElement('div');
        backdrop.id = this.getId();

        backdrop.style.position = "fixed";
        backdrop.style.left = "0px";
        backdrop.style.top = "0px";
        backdrop.style.width = "100%";
        backdrop.style.height = "100%";
        backdrop.style.display = "inline-flex";
        backdrop.style.alignItems = "flex-start";
        backdrop.style.justifyContent = "center";

        const root = ReactDOM.createRoot(backdrop);
        root.render(element);
        document.body.appendChild(backdrop);
        window.addEventListener("keydown", this.removeElementOnEscKey);

        SidebarLargeInput.closeShownInput = () => {
            SidebarLargeInput.closeShownInput = undefined;
            window.removeEventListener("keydown", this.removeElementOnEscKey);
            backdrop.remove();
            root.unmount();
            this.value = "";
            this.setValue = undefined;
            this.readableText = "";
            this.updater = undefined;
        };
    }

    /**
     * Take over the text and close the input
     */
    private submit = (newValue: string) => {
        this.value = newValue;
        this.setValue?.(newValue);
        this.updater(newValue);
        this.removeElement();
    }

    /**
     * Close the input. It is also closed by the Esc key.
     */
    removeElement = () => {
        SidebarLargeInput.closeShownInput?.();
    }

    removeElementOnEscKey = (event: KeyboardEvent) => {
        if (event.key === "Escape" || event.key === "Esc") {
            this.removeElement();
        }
    }

    // ---------------------------- elements ----------------------------

    _Element = ({ hitEnterAsOK }: { hitEnterAsOK: boolean }) => {
        const [localValue, setLocalValue] = React.useState(this.getValue());

        const formElementRef = React.useRef<HTMLFormElement>(null);
        const inputElementRef = React.useRef<HTMLInputElement>(null);

        const isChannelName = this.readableText.toLowerCase() === "channel name";
        const channelNameHint = useChannelNameHint(
            () => {
                const rectForm = formElementRef.current?.getBoundingClientRect();
                return rectForm && {
                    left: rectForm.left,
                    top: rectForm.top + rectForm.height + 5,
                    width: rectForm.width - 5,
                    maxHeight: 200,
                };
            },
            (channelName: string) => {
                setLocalValue(channelName);
                channelNameHint.hide();
            }
        );

        React.useEffect(() => {
            inputElementRef.current?.focus();
            inputElementRef.current?.select();
        }, [])

        const backgroundStyle = this.getBackgroundStyle();

        return (
            <div style={{
                display: "inline-flex",
                width: "100%",
                height: "100%",
                backgroundColor: "rgba(0, 0, 0, 0)",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
            }}>
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        width: "85%",
                        height: "70%",
                        boxSizing: "border-box",
                        zIndex: 100,
                        borderRadius: "2rem",
                        overflow: "hidden",
                        ...backgroundStyle
                    }}
                    onMouseDown={(event) => event.stopPropagation()}
                >
                    <h2>
                        Set value for <span>{this.readableText}</span>
                    </h2>
                    <form
                        ref={formElementRef}
                        style={{
                            width: "95%",
                            display: "inline-flex",
                            flexDirection: "column",
                            justifyContent: 'center',
                            alignItems: "center,",
                            marginTop: 10,
                            marginBottom: 10,
                        }}
                        onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                            event.preventDefault();
                            if (hitEnterAsOK === true) {
                                this.submit(localValue);
                            }
                        }}
                    >

                        <input
                            style={{
                                width: "100%",
                                paddingTop: 6,
                                paddingBottom: 3,
                                paddingLeft: 3,
                                paddingRight: 3,
                                fontSize: defaultFontSize * 1.2,
                                fontFamily: defaultMonoFontFamily,
                                outline: "none",
                                borderRadius: 0,
                                border: "none",
                            }}
                            ref={inputElementRef}
                            type="string"
                            spellCheck={false}
                            value={localValue}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                                const newVal = event.target.value;
                                setLocalValue(newVal);

                                if (isChannelName) {
                                    channelNameHint.search(newVal);
                                }
                            }}
                        />

                        {channelNameHint.element}

                    </form>
                    <div style={{
                        display: "inline-flex",
                        flexDirection: "row",
                    }}>
                        <ElementRectangleButton
                            defaultTextColor={"white"}
                            highlightTextColor={"white"}
                            additionalStyle={{
                                textShadow: "none",
                                marginRight: 15,
                            }}

                            handleClick={() => {
                                this.submit(localValue);
                            }}
                        >
                            OK
                        </ElementRectangleButton>
                        <ElementRectangleButton
                            defaultTextColor={"white"}
                            highlightTextColor={"white"}
                            additionalStyle={{
                                textShadow: "none",
                            }}

                            handleClick={() => {
                                this.removeElement();
                            }}
                        >
                            Cancel
                        </ElementRectangleButton>
                    </div>
                </div>
            </div>
        )
    }

    _ElementTextarea = () => {
        const [localValue, setLocalValue] = React.useState(this.getValue());
        const backgroundStyle = this.getBackgroundStyle();

        return (
            <div style={{
                display: "inline-flex",
                width: "100%",
                height: "100%",
                backgroundColor: "rgba(0, 0, 0, 0)",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
            }}>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "85%",
                    height: "80%",
                    borderRadius: 6,
                    ...backgroundStyle
                }}>
                    <h2>
                        {this.title}
                    </h2>
                    <p style={{ fontSize: 13, marginTop: 0 }}>
                        {this.readableText}
                    </p>
                    <textarea
                        style={{
                            width: "90%",
                            outline: "none",
                            border: "none",
                            flexGrow: 1,
                            marginBottom: 20,
                        }}
                        value={localValue}
                        onChange={(event) => {
                            setLocalValue(event.target.value);
                        }}
                    >
                    </textarea>
                    <ElementRectangleButton
                        handleClick={() => {
                            this.submit(localValue);
                        }}
                        additionalStyle={{
                            marginBottom: 20,
                        }}
                    >
                        OK
                    </ElementRectangleButton>
                </div>
            </div>
        )
    }

    getBackgroundStyle = () => {
        const canvas = g_widgets1.getWidget("Canvas");
        if (canvas?.getWidgetKey() === "Canvas") {
            const backgroundColor = canvas.getStyle()["backgroundColor"];
            if (typeof backgroundColor === "string") {
                const [r, g, b] = rgbaStrToRgbaArray(backgroundColor);
                if (typeof r === "number" && typeof g === "number" && typeof b === "number") {
                    if (r + g + b < 180) {
                        return liquidGlassStyle;
                    }
                }
            }
        }
        return liquidGlassStyleDark;
    }

    // ---------------------------- getters ----------------------------

    getId = () => {
        return this.id;
    }

    getValue = () => {
        return this.value;
    }
}
