import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { isEnterKey } from "../../helperWidgets/SharedElements/isEnterKey";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { TextEntrySidebar } from "./TextEntrySidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { TextEntryRule } from "./TextEntryRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { calcTextAlign } from "../calcTextAlign";
import { canEditDraft, editDraft, findShownValue, startDraft, submitDraft, type type_valueDraft, useDraft, useFirstClick } from "../valueDraft";
import { type_TextEntry_tdl, defaultTextEntryTdl } from "../../../common/types/type_widget_tdl";

export class TextEntry extends BaseWidget {
    _rules: BaseWidgetRules;

    constructor(widgetTdl: type_TextEntry_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._rules = new BaseWidgetRules(this, widgetTdl, TextEntryRule);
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
                {
                    g_widgets1?.isEditing() ?
                        // in editing mode, show everything
                        <div style={this.getElementBodyRawStyle()}>
                            <this._ElementArea></this._ElementArea>
                            {this.showResizers() ? <this._ElementResizer /> : null}
                        </div>
                        :
                        // in operating mode, skip the body layer
                        // the CPU usage is reduced by 10% 
                        // this trick is only used in TextUpdate, TextEntry and Table
                        <this._ElementArea></this._ElementArea>
                }
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
        const outline = this._getElementAreaRawOutlineStyle();
        const backgroundColor = this._getElementAreaRawBackgroundStyle();
        const additionalStyle = g_widgets1.isEditing() ? {} : this.getElementBodyRawStyle();

        return (
            <div
                // similar to TextUpdate style, the text appearance is controlled by <_ValueInputForm />
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    // in operation mode, the appearance is defined in here as body layer is skipped
                    // the runtime appearance is after this
                    ...additionalStyle,
                    outline: outline,
                    backgroundColor: backgroundColor,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ValueInputForm></this._ValueInputForm>
            </div>
        );
    };

    _ValueInputForm = () => {
        // style
        const shadowWidth = 2;
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const appearance = allText["appearance"];
        const outline = appearance === "traditional" ? "solid 1px rgba(100, 100, 250, 0.5)" : "none"
        const borderRight = appearance === "traditional" ? `solid ${shadowWidth}px rgba(255,255,255,1)` : "none";
        const borderBottom = appearance === "traditional" ? `solid ${shadowWidth}px rgba(255,255,255,1)` : "none";
        const borderLeft = appearance === "traditional" ? `solid ${shadowWidth}px rgba(100,100,100,1)` : "none";
        const borderTop = appearance === "traditional" ? `solid ${shadowWidth}px rgba(100,100,100,1)` : "none";
        const width = appearance === "contemporary" ? "100%" : `calc(100% - ${shadowWidth * 2}px)`;
        const height = appearance === "contemporary" ? "100%" : `calc(100% - ${shadowWidth * 2}px)`;
        const fontFamily = allStyle["fontFamily"];
        const fontSize = allStyle["fontSize"];
        const fontStyle = allStyle["fontStyle"];
        const fontWeight = allStyle["fontWeight"];
        const color = this._getElementAreaRawTextStyle();
        const textAlign = calcTextAlign(allText.horizontalAlign);

        const inputRef = React.useRef<HTMLInputElement>(null);
        const canEdit = canEditDraft(this);
        const [draft, setDraft] = useDraft<type_valueDraft>(inputRef, canEdit);
        const [leaveBox, handleMouseDown] = useFirstClick(inputRef, draft);
        const hasDraft = draft !== undefined;
        const text = draft?.text ?? this.calcValueText();
        const shownValue = findShownValue(this);

        // A disabled box does not keep the focus. The text in it would be out of date when the box is enabled again, and the
        // enter key would write it.
        const mustLeave = hasDraft && this.isDisabled();
        React.useEffect(() => {
            if (mustLeave) {
                inputRef.current?.blur();
            }
        }, [mustLeave]);

        // event handlers
        /**
         * submit the new value
         */
        const handleSubmit = (event: React.KeyboardEvent<HTMLInputElement>) => {
            event.currentTarget.blur();
            if (draft !== undefined) {
                submitDraft(this, draft);
            }
        };

        /**
         * From now on the text belongs to the user: new channel values do not change it until the focus is lost
         */
        const handleFocus = (event: React.FocusEvent<HTMLInputElement>) => {
            event.currentTarget.select();
            if (canEdit) {
                setDraft(startDraft(this, text, shownValue));
            }
        }

        const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
            event.preventDefault();
            if (draft === undefined && !canEdit) {
                return;
            }
            // the first key can come before the box is drawn with the focus
            setDraft(editDraft(this, draft ?? startDraft(this, text, shownValue), event.target.value));
        };

        /**
         * when the input is blurred, the displayed value goes back to the 
         * current channel value
         */
        const handleBlur = () => {
            leaveBox();
            setDraft(undefined);
        };

        /**
         * the enter key writes the text, the escape key leaves the input box
         */
        const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
            if (isEnterKey(event)) {
                handleSubmit(event);
            } else if (event.key === "Escape") {
                event.currentTarget.blur();
            }
        };

        /**
         * change mouse shape based upon write permission and editing status
         */
        const handleMouseOver = (event: React.MouseEvent<HTMLElement>) => {
            event.preventDefault();
            if (!g_widgets1.isEditing()) {
                this.showCursor(event.target as HTMLElement, () => canEditDraft(this) ? "text" : "not-allowed");
            } else {
                (event.target as HTMLElement).style["cursor"] = "default";
            }
        };

        const handleMouseOut = (event: React.MouseEvent<HTMLElement>) => {
            event.preventDefault();
            this.resetCursor(event.target as HTMLElement);
        };

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                }}
            >
                <input
                    ref={inputRef}
                    style={{
                        // transparent, the background and alarm colors are on the element behind it
                        backgroundColor: hasDraft ? allText["highlightBackgroundColor"] : "rgba(0,0,0,0)",
                        padding: 0,
                        margin: 0,
                        width: width,
                        height: height,
                        textOverflow: "clip",
                        whiteSpace: "nowrap",
                        outline: outline,
                        textAlign: textAlign,
                        color: color,
                        fontFamily: fontFamily,
                        fontSize: fontSize,
                        fontStyle: fontStyle,
                        fontWeight: fontWeight,
                        borderRight: borderRight,
                        borderBottom: borderBottom,
                        borderLeft: borderLeft,
                        borderTop: borderTop,
                    }}
                    type="text"
                    name="value"
                    onMouseOver={handleMouseOver}
                    onMouseOut={handleMouseOut}
                    value={text}
                    onMouseDown={handleMouseDown}
                    onFocus={handleFocus}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    onKeyDown={handleKeyDown}
                />
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    // -------------------- helper functions ----------------

    private calcValueText = (): string => {
        if (!this.getChannelNamesLevel0()[0]) {
            // the first PV is one of a rule
            return "";
        }
        return this.getFormattedChannelValue(this.getAllText()["showUnit"]);
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_TextEntry_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultTextEntryTdl.type);
        return structuredClone({
            ...defaultTextEntryTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = TextEntry.generateDefaultTdl;

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new TextEntrySidebar(this);
        }
    }
}
