/**
 * A point is saved relative to the size of its Polyline. The rounding removes the error of the calculation back to
 * pixels, such as 69.99999999999999 for 70.
 */
export const roundCoordinate = (value: number): number => Math.round(value * 1e6) / 1e6;
