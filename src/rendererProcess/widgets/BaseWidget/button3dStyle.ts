/**
 * The style of a push button in 3D
 *
 * @param allStyle style of the widget
 * @param appearance "traditional", or anything else for the contemporary look
 * @param backgroundColor only for the contemporary look, by default the background color of the widget
 */
export const calc3dButtonStyle = (
    allStyle: Record<string, any>,
    appearance: string | undefined,
    buttonPressed: boolean,
    backgroundColor?: string,
) => {
    return appearance === "traditional"
        ? calcTraditionalStyle(allStyle["width"], allStyle["height"], buttonPressed)
        : calcContemporaryStyle(backgroundColor ?? `${allStyle["backgroundColor"]}`);
};

/** A bright border on the side of the light and a dark one on the other side, exchanged when the button is pressed */
const calcTraditionalStyle = (width: number, height: number, buttonPressed: boolean) => {
    const shadowWidth = 2;
    const darkBorder = `solid ${shadowWidth}px rgba(100,100,100,1)`;
    const brightBorder = `solid ${shadowWidth}px rgba(255,255,255,1)`;
    const borderBottomAndRight = buttonPressed ? brightBorder : darkBorder;
    const borderTopAndLeft = buttonPressed ? darkBorder : brightBorder;

    return {
        width: width - 2 * shadowWidth,
        height: height - 2 * shadowWidth,
        borderBottom: borderBottomAndRight,
        borderTop: borderTopAndLeft,
        borderRight: borderBottomAndRight,
        borderLeft: borderTopAndLeft,
    };
};

const calcContemporaryStyle = (backgroundColor: string) => {
    const topColor = adjustRgba(backgroundColor, 8);
    const lightEdge = adjustRgba(backgroundColor, 26);
    const darkEdge = adjustRgba(backgroundColor, -18);

    return {
        width: "",
        height: "",
        borderBottom: "none",
        borderTop: "none",
        borderRight: "none",
        borderLeft: "none",

        background: `linear-gradient(to bottom, ${topColor} 0%, ${darkEdge} 100%)`,
        border: `1px solid ${darkEdge}`,
        boxShadow: `
            inset 1px 1px 0 ${lightEdge},
            inset -1px -1px 0 ${darkEdge}
        `,
        borderRadius: 3,
    };
};

/** Make a color brighter or darker. Anything that is not an rgb or rgba color stays as it is. */
const adjustRgba = (color: string, delta: number) => {
    const match = color.match(
        /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/i
    );
    if (!match) {
        return color;
    }

    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    const [, r, g, b, a = "1"] = match;

    return `rgba(${clamp(Number(r) + delta)}, ${clamp(Number(g) + delta)}, ${clamp(
        Number(b) + delta
    )}, ${a})`;
};
