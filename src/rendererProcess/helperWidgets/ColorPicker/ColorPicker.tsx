import * as React from "react";
import { HexInput } from "./HexInput";
import { RGBInput } from "./RGBInput";
import { HSVPicker } from "./HSVPicker";
import { OpacityPicker } from "./OpacityPicker";
import { PresetColors } from "./PresetColors";

// it takes rgb array
const ColorPickerRaw = ({ rgbColor, handleColorUpdate }: any) => {
	const [rgb4HSVPicker, setRgb4HSVPicker] = React.useState(rgbColor);
	const [rgb4RGBInput, setRgb4RGBInput] = React.useState(rgbColor);
	const [rgb4HexInput, setRgb4HexInput] = React.useState(rgbColor);
	const [rgb4OpacityPicker, setRgb4OpacityPicker] = React.useState(rgbColor);
	const [rgb4PresetColors, setRgb4PresetColors] = React.useState(rgbColor);

	// update other color pickers
	const handleColorUpdateHsvPicker = (newRgb: [number, number, number, number]) => {
		setRgb4RGBInput([...newRgb]);
		setRgb4HexInput([...newRgb]);
		setRgb4OpacityPicker([...newRgb]);
		setRgb4PresetColors([...newRgb]);
		handleColorUpdate([...newRgb]);
	};

	const handleColorUpdateRGBInput = (newRgb: [number, number, number, number]) => {
		setRgb4HSVPicker([...newRgb]);
		setRgb4HexInput([...newRgb]);
		setRgb4OpacityPicker([...newRgb]);
		setRgb4PresetColors([...newRgb]);
		handleColorUpdate([...newRgb]);
	};

	const handleColorUpdateHexInput = (newRgb: [number, number, number, number]) => {
		setRgb4HSVPicker([...newRgb]);
		setRgb4RGBInput([...newRgb]);
		setRgb4OpacityPicker([...newRgb]);
		setRgb4PresetColors([...newRgb]);
		handleColorUpdate([...newRgb]);
	};

	const handleColorUpdateOpacityPicker = (newRgb: [number, number, number, number]) => {
		setRgb4HSVPicker([...newRgb]);
		setRgb4HexInput([...newRgb]);
		setRgb4RGBInput([...newRgb]);
		setRgb4PresetColors([...newRgb]);
		handleColorUpdate([...newRgb]);
	};

	const handleColorUpdatePresetColors = (newRgb: [number, number, number, number]) => {
		setRgb4HSVPicker([...newRgb]);
		setRgb4HexInput([...newRgb]);
		setRgb4RGBInput([...newRgb]);
		setRgb4OpacityPicker([...newRgb]);
		handleColorUpdate([...newRgb]);
	};

	return (
		<div
			style={{
				width: "100%",
				display: "inline-flex",
				flexDirection: "column",
				position: "relative",
			}}
		>
			<HSVPicker rgb={rgb4HSVPicker} handleColorUpdate={handleColorUpdateHsvPicker}></HSVPicker>

			<RGBInput rgb={rgb4RGBInput} handleColorUpdate={handleColorUpdateRGBInput}></RGBInput>

			<HexInput rgb={rgb4HexInput} handleColorUpdate={handleColorUpdateHexInput}></HexInput>

			<div>Opacity</div>
			<OpacityPicker rgb={rgb4OpacityPicker} handleColorUpdate={handleColorUpdateOpacityPicker}></OpacityPicker>

			<PresetColors
				rgb={rgb4PresetColors}
				handleColorUpdate={handleColorUpdatePresetColors}
			/>
		</div>
	);
};

export const ColorPicker = React.memo(ColorPickerRaw);
