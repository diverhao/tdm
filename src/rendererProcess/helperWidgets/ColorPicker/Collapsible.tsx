import * as React from "react";
import { ColorPicker } from "./ColorPicker";
import { TransparencyPattern } from "./TransparencyPattern";
import { colorSumChange } from "../../../common/GlobalVariables";
import { rgbaStrToRgbaArray } from "../../../common/GlobalMethods";

/**
 * A color with its title and, after a click, the color picker below it.
 *
 * A color that is not in the rgba() format, for example a color name in a hand-written display or a rule
 * without a value, is shown in black. It changes only when the user picks a color.
 */
export const Collapsible = ({ rgbColorStr, updateFromSidebar, title, eventName }: any) => {
    const rgbColor = rgbaStrToRgbaArray(rgbColorStr);
    const handleColorUpdateCollapsible = (newColor: [number, number, number, number]) => {
        updateFromSidebar(null, eventName, newColor);
    };

    const [colorPickerVisible, setColorPickerVisible] = React.useState(false);

    return (
        <div
            style={{
                display: "inline-flex",
                flexDirection: "column",
                overflow: "visible",
                width: "100%",
            }}
        >
            <ColorTitle rgb={rgbColor} setColorPickerVisible={setColorPickerVisible} title={title} />
            {colorPickerVisible ? <ColorPicker rgbColor={rgbColor} handleColorUpdate={handleColorUpdateCollapsible}></ColorPicker> : null}
        </div>
    );
};

// ---------------------- title line ------------------------

const ColorTitle = ({ rgb, setColorPickerVisible, title }: any) => {
    return (
        <div
            style={{
                display: "inline-flex",
                position: "relative",
                flexDirection: "row",
                width: "100%",
                justifyContent: "space-between",
                alignItems: "center",
                marginTop: 3,
                marginBottom: 3,
            }}
        >
            <div
                style={{
                    display: "inline-flex",
                    position: "relative",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    margin: 0,
                    height: "100%",
                    width: "100%",
                }}
            >
                <div>{title} &nbsp;</div>
                <ColorIndicator
                    handleClick={() => {
                        setColorPickerVisible((prev: boolean) => {
                            return !prev;
                        });
                    }}
                    rgb={rgb}
                />
            </div>
        </div>
    );
};

// ----------------- color indicator on title line --------------------

const ColorIndicator = ({ rgb, handleClick }: any) => {
    return (
        <ElementColorIndicatorContainer onClick={handleClick}>
            <TransparencyPattern
                style={{
                    position: "relative",
                    height: "15px",
                    aspectRatio: "1/1",
                    borderStyle: "none",
                    borderRadius: 2,
                    display: "inline-block",
                }}
            />
            <ElementColorBlock presetColor={rgb}></ElementColorBlock>
        </ElementColorIndicatorContainer>
    );
};

const ElementColorBlock = ({ presetColor }: any) => {
    return (
        <div
            style={{
                left: 0,
                top: 0,
                position: "absolute",
                display: "inline-block",
                boxSizing: "border-box",
                width: 15,
                aspectRatio: "1/1",
                opacity: presetColor[3] / 100,
                borderRadius: 2,
                borderWidth: 1,
                borderStyle: presetColor[0] + presetColor[1] + presetColor[2] > colorSumChange ? "solid" : "none",
                borderColor: "rgb(230, 230, 230)",
                background: `rgb(${presetColor[0]}, ${presetColor[1]}, ${presetColor[2]})`,
            }}
        >
        </div>
    )
}

const ElementColorIndicatorContainer = ({ children, onClick }: any) => {
    return (
        <div style={{
            position: "relative",
            height: "100%",
            boxSizing: "border-box",
            cursor: "pointer",
        }}
            onClick={onClick}
        >
            {children}
        </div>
    )
}
