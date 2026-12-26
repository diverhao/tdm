import type { CSSProperties } from "react";

/**
 * The 8 resizers around a selected widget: A is the top left corner, the others follow clockwise.
 *
 * The order is important: the corners lie on top of the edges, BDFH -> ACEG
 */
export const resizerNames = ["B", "D", "F", "H", "A", "C", "E", "G"] as const;

export type type_resizer_name = typeof resizerNames[number];

/** The cursors of a widget that is not rotated, clockwise from the top left corner */
const cursors: Record<type_resizer_name, string> = {
    A: "nwse-resize", B: "ns-resize", C: "nesw-resize", D: "ew-resize", E: "nwse-resize", F: "ns-resize", G: "nesw-resize", H: "ew-resize",
};

/**
 * Which resizer the user sees at this place. The right edge (D) of a widget that is rotated by 90 degrees is at the
 * bottom, so it looks like F.
 */
export function turnResizer(name: type_resizer_name, angle: number): type_resizer_name {
    const clockwise = Object.keys(cursors) as type_resizer_name[];
    const turned = clockwise.indexOf(name) + Math.round(angle / 45);
    return clockwise[((turned % 8) + 8) % 8];
}

/**
 * Positions of the resizers. They are placed inside the border of the widget and turn with it.
 *
 * @param angle of the widget in degrees
 */
export function calcResizerStyles(width: number, height: number, borderWidth: number, angle: number): Record<type_resizer_name, CSSProperties> {
    const offset = -5 - borderWidth;
    const common = (name: type_resizer_name): CSSProperties =>
        ({ backgroundColor: "transparent", position: "absolute", opacity: 1, cursor: cursors[turnResizer(name, angle)] });
    const corner = (name: type_resizer_name): CSSProperties => ({ ...common(name), width: 10, height: 10 });
    const horizontalEdge = (name: type_resizer_name): CSSProperties =>
        ({ ...common(name), width: `${100 * (1 + (2 * borderWidth) / width)}%`, height: 10 });
    const verticalEdge = (name: type_resizer_name): CSSProperties =>
        ({ ...common(name), width: 10, height: `${100 * (1 + (2 * borderWidth) / height)}%` });
    return {
        A: { ...corner("A"), left: offset, top: offset },
        B: { ...horizontalEdge("B"), left: offset, top: offset },
        C: { ...corner("C"), right: offset, top: offset },
        D: { ...verticalEdge("D"), right: offset, top: offset },
        E: { ...corner("E"), right: offset, bottom: offset },
        F: { ...horizontalEdge("F"), left: offset, bottom: offset },
        G: { ...corner("G"), left: offset, bottom: offset },
        H: { ...verticalEdge("H"), left: offset, top: offset },
    };
}
