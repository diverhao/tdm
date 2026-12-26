/** Move a coordinate or a size to the nearest grid line. A grid of 1.5 pixels or less is off. */
export function snapToGrid(value: number, gridSize: number): number {
    return gridSize > 1.5 ? Math.round(value / gridSize) * gridSize : Math.round(value);
}
