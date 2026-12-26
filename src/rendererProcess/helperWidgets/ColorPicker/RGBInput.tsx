import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";

const RGBInputRaw = ({ rgb, handleColorUpdate }: any) => {
	const [rgbColor, setRgbColor] = React.useState([...rgb]);

	React.useEffect(() => {
		let red = Math.round(rgb[0]);
		let green = Math.round(rgb[1]);
		let blue = Math.round(rgb[2]);
		let opacity = rgb[3];
		setRgbColor([red, green, blue, opacity]);
	}, [rgb]);

	const handleChange = (event: React.ChangeEvent<HTMLInputElement>, index: number) => {
		const parsed = parseInt(event.target.value);
		// an empty box shows 0, but the color changes only when a number is typed
		const isEmpty = isNaN(parsed);
		const value = isEmpty ? 0 : parsed;
		const maxValue = index === 3 ? 100 : 255;
		if (value < 0 || value > maxValue) {
			return;
		}

		const newColor = [...rgbColor];
		newColor[index] = value;
		setRgbColor(newColor);
		if (isEmpty) {
			return;
		}
		handleColorUpdate(newColor);
		const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
		history.registerAction();
	};

	const _divStyle: Record<string, any> = {
		display: "inline-flex",
		flexDirection: "column",
		justifyContent: "center",
		alignItems: "center",
		width: "22%",
	};

	const _inputStyle: Record<string, any> = {
		width: "100%",
		textAlign: "center",
		boxSizing: "border-box",
	};

	return (
		<div
			style={{
				display: "inline-flex",
				justifyContent: "space-between",
				alignItems: "center",
				width: "100%",
				flexDirection: "row",
				marginTop: 3,
				marginBottom: 3,
			}}
		>
			<div style={_divStyle}>
				<input value={rgbColor[0]} type="text" style={_inputStyle} onChange={(event) => handleChange(event, 0)}></input>R{" "}
			</div>
			<div style={_divStyle}>
				<input value={rgbColor[1]} type="text" style={_inputStyle} onChange={(event) => handleChange(event, 1)}></input>G{" "}
			</div>
			<div style={_divStyle}>
				<input value={rgbColor[2]} type="text" style={_inputStyle} onChange={(event) => handleChange(event, 2)}></input>B{" "}
			</div>
			<div style={_divStyle}>
				<input value={rgbColor[3]} type="text" style={_inputStyle} onChange={(event) => handleChange(event, 3)}></input>A{" "}
			</div>
		</div>
	);
};

export const RGBInput = React.memo(RGBInputRaw);
