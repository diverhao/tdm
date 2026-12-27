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

	// an empty box shows 0 until the user leaves it, but the color changes only when a number is typed
	const [emptyIndex, setEmptyIndex] = React.useState<number | undefined>(undefined);

	const handleChange = (event: React.ChangeEvent<HTMLInputElement>, index: number) => {
		const value = parseInt(event.target.value);
		const maxValue = index === 3 ? 100 : 255;
		if (value < 0 || value > maxValue) {
			return;
		}
		if (isNaN(value)) {
			setEmptyIndex(index);
			return;
		}

		const newColor = [...rgbColor];
		newColor[index] = value;
		setEmptyIndex(undefined);
		setRgbColor(newColor);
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
			{["R", "G", "B", "A"].map((name, index) => (
				<div key={name} style={_divStyle}>
					<input
						value={index === emptyIndex ? 0 : rgbColor[index]}
						type="text"
						style={_inputStyle}
						onChange={(event) => handleChange(event, index)}
						onBlur={() => setEmptyIndex(undefined)}
					></input>{name}{" "}
				</div>
			))}
		</div>
	);
};

export const RGBInput = React.memo(RGBInputRaw);
