
/**
 * Smootherize polyline curve
 * 
 * https://codepen.io/francoisromain/pen/XabdZm?html-preprocessor=slim
 */
export class PolylineSmoother {
	static smoothing = 0.19;

	static convertPoints = (pointsX: number[], pointsY: number[]) => {
		const result: [number, number][] = [];
		for (let ii = 0; ii < pointsX.length; ii++) {
			result.push([pointsX[ii], pointsY[ii]]);
		}
		return result;
	};

	static line = (pointA: [number, number], pointB: [number, number]) => {
		const lengthX = pointB[0] - pointA[0];
		const lengthY = pointB[1] - pointA[1];
		return {
			length: Math.sqrt(Math.pow(lengthX, 2) + Math.pow(lengthY, 2)),
			angle: Math.atan2(lengthY, lengthX),
		};
	};

	static controlPoint =
		(
			line: (
				pointA: [number, number],
				pointB: [number, number]
			) => {
				length: number;
				angle: number;
			},
			smooth: number
		) =>
		(current: [number, number], previous: [number, number], next: [number, number], reverse: boolean) => {
			const p = previous || current;
			const n = next || current;
			const l = line(p, n);

			const angle = l.angle + (reverse ? Math.PI : 0);
			const length = l.length * smooth;
			const x = current[0] + Math.cos(angle) * length;
			const y = current[1] + Math.sin(angle) * length;
			return [x, y];
		};

	static bezierCommand =
		(controlPoint: (current: [number, number], previous: [number, number], next: [number, number], reverse: boolean) => number[]) =>
		(point: [number, number], i: number, a: [number, number][]) => {
			const cps = controlPoint(a[i - 1], a[i - 2], point, false);
			const cpe = controlPoint(point, a[i - 1], a[i + 1], true);
			return `C ${cps[0]},${cps[1]} ${cpe[0]},${cpe[1]} ${point[0]},${point[1]}`;
		};

	static svgPath = (points: [number, number][], command: (point: [number, number], i: number, a: [number, number][]) => string) => {
		return points.reduce(
			(acc, e, i, a) => (i === 0 ? `M ${e[0]},${e[1]} ` : `${acc} ${command(e, i, a)}`),
			""
		);
	};

	/** The path data of a smooth curve through the given points. */
	static smooth = (pointsX: number[], pointsY: number[]): string => {
		const points = this.convertPoints(pointsX, pointsY);
		return this.svgPath(points, this.bezierCommand(this.controlPoint(this.line, this.smoothing)));
	};
}
