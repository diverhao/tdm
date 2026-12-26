import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { getElementAbsolutePosition } from "./getElementAbsolutePosition";
import { TransparencyPattern } from "./TransparencyPattern";

const opacity2x = (opacity: number, pickerSize: number, elementRef: React.MutableRefObject<any>): number => {
	return Math.round(pickerSize / 2 + (opacity / 100) * (getElementAbsolutePosition(elementRef).width - pickerSize));
};

const x2opacity = (x: number, pickerSize: number, elementRef: React.MutableRefObject<any>): number => {
	return Math.round((100 * (x - pickerSize / 2)) / (getElementAbsolutePosition(elementRef).width - pickerSize));
};

// rgb is a 4-number array, rgba
const OpacityPickerRaw = ({ handleColorUpdate, rgb }: any) => {
	return (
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
			<TransparencyPattern
				style={{
					position: "absolute",
					height: "100%",
					width: "100%",
					borderRadius: 2,
					display: "inline-block",
				}}
			/>
			<_OpacityPicker rgb={rgb} handleColorUpdate={handleColorUpdate} />
		</div>
	);
};

export const OpacityPicker = React.memo(OpacityPickerRaw);

const _OpacityPicker = ({ handleColorUpdate, rgb }: any) => {
	const posRef = React.useRef(null);
	// fixed size
	const pickerSize = 10;
	const [x, setX] = React.useState(opacity2x(rgb[3], pickerSize, posRef));

	React.useEffect(() => {
		setX(opacity2x(rgb[3], pickerSize, posRef));
	}, [rgb]);

	React.useEffect(() => {
		// getBoundingClientRect() is not consistent upon first-time rendering
		setTimeout(() => {
			setX(opacity2x(rgb[3], pickerSize, posRef));
		}, 0);
	}, []);

	const moveTo = (clientX: number) => {
		// the picker can go away in the middle of a drag, for example with the Esc key
		if (posRef.current === null) {
			return;
		}
		const { left, width } = getElementAbsolutePosition(posRef);
		const opacityX = Math.max(Math.min(clientX - left, width - pickerSize / 2), pickerSize / 2);
		setX(opacityX);
		handleColorUpdate([rgb[0], rgb[1], rgb[2], x2opacity(opacityX, pickerSize, posRef)]);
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
	const opacityStyle2 = `.opacity-style-2 {background: linear-gradient(to right, rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0), rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 1))}`;

	return (
		<div
			ref={posRef}
			style={{
				position: "absolute",
				height: "100%",
				width: "100%",
				borderRadius: 2,
				display: "inline-block",
			}}
			className={"opacity-style-2"}
			onMouseDown={handleMouseDown}
		>
			<style>{opacityStyle2}</style>
			<div
				style={{
					left: x - pickerSize / 2,
					top: 0,
					width: pickerSize,
					height: "100%",
					borderRadius: 2,
					backgroundColor: "white",
					position: "absolute",
					display: "inline-block",
					borderStyle: "solid",
					borderWidth: "1px",
					borderColor: "black",
					boxSizing: "border-box",
				}}
			></div>
		</div>
	);
};
