import * as React from "react";
import { rgb2hsv, hsv2rgb } from "./Helper";
import { getElementAbsolutePosition } from "./getElementAbsolutePosition";
import { g_widgets1 } from "../../global/GlobalVariables";

/** The positions of the handles: x of the hue, x of the saturation and y of the brightness. The opacity is only passed on. */
const hsv2xxy = (
	hsv: [number, number, number, number],
	pickerSize: number,
	elementRef: React.MutableRefObject<any>
): [number, number, number, number] => {
	const hue = hsv[0];
	const sat = hsv[1];
	const val = hsv[2];
	const hueX = Math.round(pickerSize / 2 + (hue / 360) * (getElementAbsolutePosition(elementRef).width - pickerSize));
	const satX = Math.round((sat / 100) * getElementAbsolutePosition(elementRef).width);
	const valY = Math.round((1 - val / 100) * getElementAbsolutePosition(elementRef).width);
	return [hueX, satX, valY, hsv[3]];
};

const xxy2hsv = (
	xxy: [number, number, number, number],
	pickerSize: number,
	elementRef: React.MutableRefObject<any>
): [number, number, number, number] => {
	const hueX = xxy[0];
	const satX = xxy[1];
	const valY = xxy[2];
	const hue = (360 * (hueX - pickerSize / 2)) / (getElementAbsolutePosition(elementRef).width - pickerSize);
	const sat = (100 * satX) / getElementAbsolutePosition(elementRef).width;
	const val = 100 * (1 - valY / getElementAbsolutePosition(elementRef).width);
	return [hue, sat, val, xxy[3]];
};

const HSVPickerRaw = ({ handleColorUpdate, rgb }: any) => {
	const [hsv, setHsv] = React.useState(rgb2hsv(rgb));

	React.useEffect(() => {
		setHsv(rgb2hsv(rgb));
	}, [rgb]);

	return (
		<>
			{/* saturate and light picker */}
			<div
				style={{
					position: "relative",
					display: "inline-block",
					width: "100%",
					aspectRatio: "1/1",
                    marginTop: 3,
                    marginBottom: 3,
    
				}}
			>
				{/* saturation and lightness pickers */}
				<_SatLitBg hsv={hsv} />
				<_SatLitPicker hsv={hsv} handleColorUpdate={handleColorUpdate} setHsv={setHsv} />
			</div>

			{/* hue picker */}
			<div
				style={{
					position: "relative",
					display: "inline-block",
					width: "100%",
					aspectRatio: "12/1",
                    marginTop: 3,
                    marginBottom: 3,
                    }}
			>
				<_HueBg />
				<_HuePicker hsv={hsv} handleColorUpdate={handleColorUpdate} setHsv={setHsv} />
			</div>
		</>
	);
};

export const HSVPicker = React.memo(HSVPickerRaw);

const _SatLitBg = ({ hsv }: any) => {
	const satLitBgStyle: string = `
    .saturation-white {
      background: linear-gradient(to right, #fff, rgba(255,255,255,0));
    }
    .saturation-black {
      background: linear-gradient(to top, #000, rgba(0,0,0,0));
    }`;

	return (
		<>
			{/* color */}
			<div
				style={{
					position: "absolute",
					width: "100%",
					height: "100%",
					background: `hsl(${hsv[0]}, 100%, 50%)`,
					opacity: 1,
				}}
			>
				{" "}
				<style>{satLitBgStyle}</style>{" "}
			</div>
			{/* white background */}
			<div
				style={{
					position: "absolute",
					width: "100%",
					height: "100%",

					opacity: 1,
				}}
				className="saturation-white"
			></div>
			{/* black background */}
			<div
				style={{
					position: "absolute",
					width: "100%",
					height: "100%",
					opacity: 1,
				}}
				className="saturation-black"
			></div>
		</>
	);
};

const _SatLitPicker = ({ hsv, handleColorUpdate, setHsv}: any) => {
	const posRef = React.useRef(null);
	const pickerSize = 14;
	const [xxy, setXxy] = React.useState(hsv2xxy(hsv, pickerSize, posRef));

    React.useEffect(() => {
        setXxy(hsv2xxy(hsv, pickerSize, posRef));
    }, [hsv])

	React.useEffect(() => {
		// getBoundingClientRect() is not consistent upon first-time rendering
		setTimeout(() => {
			setXxy(hsv2xxy(hsv, pickerSize, posRef));
		}, 0);
	}, []);

	// The square does not change the hue, so the exact hue is used and not its position, which is rounded to a pixel.
	const moveTo = (clientX: number, clientY: number) => {
		// the picker can go away in the middle of a drag, for example with the Esc key
		if (posRef.current === null) {
			return;
		}
		const { left, top, width } = getElementAbsolutePosition(posRef);
		const satX = Math.max(Math.min(clientX - left, width), 0);
		const valY = Math.max(Math.min(clientY - top, width), 0);
		const newXxy: [number, number, number, number] = [xxy[0], satX, valY, hsv[3]];
		const [, sat, val] = xxy2hsv(newXxy, pickerSize, posRef);
		const newHsv: [number, number, number, number] = [hsv[0], sat, val, hsv[3]];

		setXxy(newXxy);
		setHsv(newHsv);
		handleColorUpdate(hsv2rgb(newHsv));
	};

	const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>): void => {
		event.preventDefault();
		moveTo(event.clientX, event.clientY);

		window.addEventListener("mousemove", handleMouseMove);
		window.addEventListener("mouseup", handleMouseUp);
	};

	const handleMouseMove = (event: MouseEvent) => {
		event.preventDefault();
		moveTo(event.clientX, event.clientY);
	};

	const handleMouseUp = (event: MouseEvent) => {
		event.preventDefault();
		window.removeEventListener("mousemove", handleMouseMove);
		window.removeEventListener("mouseup", handleMouseUp);
        const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
        history.registerAction();
	};

	return (
		<div
			style={{
				position: "absolute",
				width: "100%",
				height: "100%",
				backgroundColor: "rgba(255, 0, 0, 0)",
                overflow: "hidden"
			}}
			onMouseDown={handleMouseDown}
			ref={posRef}
		>
			<div
				style={{
					position: "absolute",
					left: xxy[1] - pickerSize / 2,
					top: xxy[2] - pickerSize / 2,
					width: pickerSize,
					height: pickerSize,
					backgroundColor: "transparent",
					borderRadius: "50%",
					borderWidth: 2,
					borderColor: "white",
					borderStyle: "solid",
					opacity: 1,
                    boxSizing: "border-box"
				}}
			>
				{" "}
			</div>
		</div>
	);
};

const _HueBg = () => {
	const hueStyle2 = `.hue-horizontal { background: linear-gradient(to right, #f00 0%, #ff0 17%, #0f0
        33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%);}`;

	return (
		<div
			className={"hue-horizontal"}
			style={{
				position: "absolute",
				display: "inline-block",
				width: "100%",
                height: "100%",
				backgroundColor: "rgba(0,0,255, 0.3)",
			}}
		>
			<style>{hueStyle2}</style>
		</div>
	);
};

const _HuePicker = ({ setHsv, hsv, handleColorUpdate}: any) => {
	const posRef = React.useRef(null);

    // fixed size
	const pickerSize = 10;
	const [xxy, setXxy] = React.useState(hsv2xxy(hsv, pickerSize, posRef));

    React.useEffect(() => {
        setXxy(hsv2xxy(hsv, pickerSize, posRef));
    }, [hsv])

	React.useEffect(() => {
		// getBoundingClientRect() is not consistent upon first-time rendering
		setTimeout(() => {
			setXxy(hsv2xxy(hsv, pickerSize, posRef));
		}, 0);
	}, []);

	// The bar does not change saturation and brightness, so their exact values are used and not the rounded positions.
	const moveTo = (clientX: number) => {
		// the picker can go away in the middle of a drag, for example with the Esc key
		if (posRef.current === null) {
			return;
		}
		const { left, width } = getElementAbsolutePosition(posRef);
		const hueX = Math.max(Math.min(clientX - left, width - pickerSize / 2), pickerSize / 2);
		const newXxy: [number, number, number, number] = [hueX, xxy[1], xxy[2], hsv[3]];
		const [hue] = xxy2hsv(newXxy, pickerSize, posRef);
		const newHsv: [number, number, number, number] = [hue, hsv[1], hsv[2], hsv[3]];

		setXxy(newXxy);
		setHsv(newHsv);
		handleColorUpdate(hsv2rgb(newHsv));
	};

	const handleMouseMove = (event: MouseEvent) => {
		event.preventDefault();
		moveTo(event.clientX);
	};

	const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>): void => {
		event.preventDefault();
		moveTo(event.clientX);

		window.addEventListener("mousemove", handleMouseMove);
		window.addEventListener("mouseup", handleMouseUp);
	};

	const handleMouseUp = (event: MouseEvent) => {
		event.preventDefault();
		window.removeEventListener("mousemove", handleMouseMove);
		window.removeEventListener("mouseup", handleMouseUp);
        const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
        history.registerAction();
	};

	return (
		<div
			ref={posRef}
			style={{
				position: "absolute",
				display: "inline-block",
				width: "100%",
                height: "100%",
				backgroundColor: "rgba(255,255,0, 0)",
			}}
			onMouseDown={handleMouseDown}
		>
			<div
				style={{
					position: "absolute",
					left: xxy[0] - pickerSize / 2,
					top: 0,
					height: "100%",
					width: pickerSize,
					backgroundColor: "white",
					borderRadius: "2px",
					borderWidth: "1px",
					borderColor: "black",
					borderStyle: "solid",
                    boxSizing: "border-box"
				}}
			>
				{" "}
			</div>
		</div>
	);
};
