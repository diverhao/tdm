import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";

export const ElementRectangleButtonDefaultBackgroundColor = "rgba(65, 115, 183, 1)";
export const ElementRectangleButtonDefaultTextColor = "rgba(255,255,255,1)";
export const ElementRectangleButtonHighlightBackgroundColor = "rgba(65, 115, 183, 0.8)";
export const ElementRectangleButtonHighlightTextColor = "rgba(255,255,255,1)";

export const ElementRectangleButton = (
    {
        children,
        handleClick = (_event: React.MouseEvent<HTMLDivElement>) => { },
        handleMouseDown = (_event: React.MouseEvent<HTMLDivElement>) => { },
        defaultBackgroundColor = ElementRectangleButtonDefaultBackgroundColor,
        highlightBackgroundColor = ElementRectangleButtonHighlightBackgroundColor,
        defaultTextColor = ElementRectangleButtonDefaultTextColor,
        highlightTextColor = ElementRectangleButtonHighlightTextColor,
        fontSize = defaultFontSize,
        paddingTop = 5,
        paddingBottom = 5,
        paddingLeft = 10,
        paddingRight = 10,
        marginLeft = 0,
        marginRight = 0,
        marginTop = 0,
        marginBottom = 0,
        borderRadius = 2,
        tabIndex,
        additionalStyle = {}
    }: {
        children?: React.ReactNode;
        handleClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
        handleMouseDown?: (event: React.MouseEvent<HTMLDivElement>) => void;
        defaultBackgroundColor?: string;
        highlightBackgroundColor?: string;
        defaultTextColor?: string;
        highlightTextColor?: string;
        fontSize?: string | number;
        paddingTop?: number;
        paddingBottom?: number;
        paddingLeft?: number;
        paddingRight?: number;
        marginLeft?: number;
        marginRight?: number;
        marginTop?: number;
        marginBottom?: number;
        borderRadius?: number;
        /** With a number the button can get the focus, then the Enter and space keys press it. */
        tabIndex?: number;
        additionalStyle?: React.CSSProperties;
    }) => {

    const elementRef = React.useRef<HTMLDivElement>(null);
    return (
        <div
            ref={elementRef}
            tabIndex={tabIndex}
            style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                border: "none",
                boxSizing: "border-box",
                backgroundColor: defaultBackgroundColor,
                fontSize: fontSize,
                color: defaultTextColor,
                paddingTop: paddingTop,
                paddingBottom: paddingBottom,
                paddingLeft: paddingLeft,
                paddingRight: paddingRight,
                marginLeft: marginLeft,
                marginRight: marginRight,
                marginTop: marginTop,
                marginBottom: marginBottom,
                borderRadius: borderRadius,
                ...additionalStyle
            }}
            onMouseEnter={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["backgroundColor"] = highlightBackgroundColor;
                    elementRef.current.style["color"] = highlightTextColor;
                    elementRef.current.style["cursor"] = "pointer";
                }
            }}
            onMouseLeave={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["backgroundColor"] = defaultBackgroundColor;
                    elementRef.current.style["color"] = defaultTextColor;
                    elementRef.current.style["cursor"] = "default";
                }
            }}
            onClick={(event) => {
                event?.preventDefault();
                handleClick(event);
            }}
            onKeyDown={(event) => {
                if (tabIndex !== undefined && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    event.currentTarget.click();
                }
            }}
            onMouseDown={(event) => {
                event?.preventDefault();
                // the other buttons open the menu or move the window
                if (event.button === 0) {
                    handleMouseDown(event);
                }
            }}
        >
            {children}
        </div>
    )
}
