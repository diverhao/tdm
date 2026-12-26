import * as React from "react";
import { parseCSSAngle } from "../../../common/GlobalMethods";
import { parseNumberText } from "../../channel/parseNumberText";
import { calcRotatedSize, undoRotationOfMovement } from "../../global/PlotHelpers";
import { ElementRectangleButton } from "./RectangleButton";

/** What the user entered. A field that was not edited, or that does not hold a number, is undefined. */
export type type_StepSettingsInput = {
    value: number | undefined;
    stepSize: number | undefined;
};

// size of the form in pixels, with a little space around it
const formWidth = 215;
const formHeight = 115;

/**
 * Where the form opens: below the widget, or beside or above it if there is no space in the window. It is upright also
 * when the widget is rotated.
 *
 * @param widgetStyle style of the widget that contains the form
 * @param align the side of the widget where the form begins when it is below
 */
export const placeStepSettings = (
    { left, top, width, height, transform }: Record<string, any>,
    align: "left" | "right",
): React.CSSProperties => {
    const [halfWidth, halfHeight] = calcRotatedSize(width / 2, height / 2, transform);
    const centerX = left + width / 2 - window.scrollX;
    const centerY = top + height / 2 - window.scrollY;
    const { clientWidth, clientHeight } = document.documentElement;

    let x = centerX + (align === "left" ? -halfWidth : halfWidth);
    let y = centerY + halfHeight;
    if (y + formHeight > clientHeight) {
        if (centerX + halfWidth + formWidth <= clientWidth) {
            // right
            x = centerX + halfWidth;
            y = centerY - halfHeight;
        } else if (centerX - halfWidth - formWidth >= 0) {
            // left
            x = centerX - halfWidth - formWidth;
            y = centerY - halfHeight;
        } else {
            // above
            y = centerY - halfHeight - formHeight;
        }
    }
    x = Math.max(Math.min(x, clientWidth - formWidth), 0);
    y = Math.max(Math.min(y, clientHeight - formHeight), 0);

    // the form rotates around its center, back to the directions of the window
    const [dx, dy] = undoRotationOfMovement(x + formWidth / 2 - centerX, y + formHeight / 2 - centerY, transform);
    return {
        left: width / 2 + dx - formWidth / 2,
        top: height / 2 + dy - formHeight / 2,
        transform: `rotate(${-parseCSSAngle(transform)}deg)`,
    };
};

/** Convert the text of a number field, undefined if it is empty, or if it is not a number that can be written as it was typed */
export const parseNumberField = (text: string): number | undefined => {
    try {
        return parseNumberText(text);
    } catch {
        return undefined;
    }
};

const NumberField = ({ label, name, text, setText }: { label: string; name: string; text: string; setText: (text: string) => void }) => {
    return (
        <form
            style={{
                display: "inline-flex",
                flexDirection: "row",
                margin: "3px",
                justifyContent: "space-between",
                alignItems: "center",
                width: "100%",
            }}
            onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                event.preventDefault();
            }}
        >
            <label>{label}</label>
            <input
                style={{
                    width: "60%",
                    fontSize: 15,
                }}
                type="number"
                name={name}
                step="any"
                value={text}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                    setText(event.target.value);
                }}
            />
        </form>
    );
};

/**
 * Settings of a widget that changes its PV in steps, such as Spinner and ScaledSlider.
 *
 * The PV can change while this form is open, so OK reports only what the user edited.
 */
export const StepSettings = ({ value, stepSize, style, onOk, onCancel }: {
    value: number | undefined;
    stepSize: number | undefined;
    // position and font size
    style: React.CSSProperties;
    onOk: (input: type_StepSettingsInput) => void;
    onCancel: () => void;
}) => {
    // the fields hold text, otherwise they cannot be cleared while typing; undefined until edited
    const [valueText, setValueText] = React.useState<string | undefined>(undefined);
    const [stepSizeText, setStepSizeText] = React.useState<string | undefined>(undefined);
    const [initialValue] = React.useState(value);

    return (
        <div
            style={{
                display: "inline-flex",
                position: "absolute",
                flexDirection: "column",
                backgroundColor: "white",
                width: 200,
                border: "solid 1px black",
                padding: 5,
                borderRadius: 5,
                ...style,
            }}
        >
            <NumberField label="Value: " name="value" text={valueText ?? `${initialValue ?? ""}`} setText={setValueText} />
            <NumberField label="Step Size: " name="stepSize" text={stepSizeText ?? `${stepSize ?? ""}`} setText={setStepSizeText} />
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    margin: 3,
                    width: "100%",
                    justifyContent: "space-evenly",
                }}
            >
                <ElementRectangleButton
                    handleClick={() => {
                        onOk({
                            value: valueText === undefined ? undefined : parseNumberField(valueText),
                            stepSize: stepSizeText === undefined ? undefined : parseNumberField(stepSizeText),
                        });
                    }}
                >
                    OK
                </ElementRectangleButton>
                <ElementRectangleButton handleClick={onCancel}>
                    Cancel
                </ElementRectangleButton>
            </div>
        </div>
    );
};
