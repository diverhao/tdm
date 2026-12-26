/** The SVG dash pattern of a line style. */
export const strokeDasharray = (lineStyle: string, lineWidth: number): string => {
    switch (lineStyle) {
        case "dotted":
            return `${lineWidth},${lineWidth}`;
        case "dashed":
            return `${4 * lineWidth},${2 * lineWidth}`;
        case "dash-dot":
            return `${4 * lineWidth},${lineWidth},${lineWidth},${lineWidth}`;
        case "dash-dot-dot":
            return `${4 * lineWidth},${lineWidth},${lineWidth},${lineWidth},${lineWidth},${lineWidth}`;
        default:
            return "";
    }
};
