import * as React from "react";
import { presetColors } from "../../../common/GlobalVariables";
import { PresetColor } from "./PresetColor";

export const PresetColors = ({ rgb, handleColorUpdate }: any) => {
	const matchPresetColor = (newColor: number[]) => {
		for (let ii in presetColors) {
			if (
				presetColors[ii][0] === newColor[0] &&
				presetColors[ii][1] === newColor[1] &&
				presetColors[ii][2] === newColor[2] &&
				presetColors[ii][3] === newColor[3]
			) {
				return ii;
			}
		}
		return "";
	};

	const [selectedColorName, setSelectedColorName] = React.useState(matchPresetColor(rgb));
	const [overedColorName, setOveredColorName] = React.useState("");

	React.useEffect(() => {
		setSelectedColorName(matchPresetColor(rgb));
	}, [rgb]);

	return (
		<div
			style={{
				position: "relative",
				display: "inline-block",
				width: "100%",
				marginTop: 3,
				marginBottom: 3,
			}}
		>
			<div>{overedColorName === "" ? selectedColorName : overedColorName} &nbsp;</div>
			<div
				style={{
					position: "relative",
					display: "inline-flex",
					justifyContent: "flex-start",
					alignItems: "center",
					flexWrap: "wrap",
					flexDirection: "row",
					width: "100%",
				}}
			>
				{Object.keys(presetColors).map((key) => {
					return (
						<PresetColor
							key={key}
							colorName={key}
							handleColorUpdate={handleColorUpdate}
							setOveredColorName={setOveredColorName}
							setSelectedColorName={setSelectedColorName}
							selectedColorName={selectedColorName}
						></PresetColor>
					);
				})}
			</div>
		</div>
	);
};
