/** The alignment of the lines in a text with several lines, for a horizontal alignment of the flex box around it. */
export const calcTextAlign = (horizontalAlign: string): "left" | "center" | "right" => {
    return horizontalAlign === "flex-start" ? "left" : horizontalAlign === "center" ? "center" : "right";
};
