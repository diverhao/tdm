import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";

// the slider: width of the block that can be moved [px], and the values at its two ends
const blockWidth = 10;
const valueMin = 0;
const valueMax = 1;

/**
 * Represents the picture opacity in the sidebar.
 */
export class SidebarPictureOpacity extends SidebarComponent {
	moving: boolean = false;
	private _initialOpacity: number = 0;

	_Element = () => {
		// empty while there is no number in the input box
		const [opacity, setOpacity] = React.useState<number | "">(parseFloat(this.getText()["opacity"]));
		const elementRef = React.useRef<HTMLDivElement>(null);
		const [blockLeft, setBlockLeft] = React.useState(0);

		const calcParameters = (x: number) => {
			const elementRefCurrent = elementRef.current;
			if (elementRefCurrent !== null) {
				const element = elementRefCurrent.getBoundingClientRect();
				const barWidth = element.width;
				const relativeX = x - element.x;
				const blockLeft = Math.min(Math.max(relativeX, blockWidth / 2), barWidth - blockWidth / 2) - blockWidth / 2;
				const value = valueMin + (blockLeft / (barWidth - blockWidth)) * (valueMax - valueMin);
				return [(Math.round((value * 100) / (valueMax - valueMin)) * (valueMax - valueMin)) / 100, blockLeft];
			} else {
				return [0, 0];
			}
		};

		// render again to correctly position the moving block
		React.useEffect(() => {
			const elementRefCurrent = elementRef.current;
			if (elementRefCurrent !== null) {
				const element = elementRefCurrent.getBoundingClientRect();
				const barWidth = element.width;
				const blockLeft = ((barWidth - blockWidth) * (parseFloat(this.getText()["opacity"]) - valueMin)) / (valueMax - valueMin);
				setBlockLeft(blockLeft);
			}
		});

		const handleMouseDown = (event: React.MouseEvent) => {
			this._initialOpacity = this.getText()["opacity"];
			const x = event.clientX;
			const [value, blockLeft] = calcParameters(x);
			this.moving = true;
			window.addEventListener("mousemove", handleMouseMoving);
			window.addEventListener("mouseup", handleMouseUp);
			setBlockLeft(blockLeft);
			setOpacity(value);
			this.updateWidget(undefined, value, false);
		};

		const handleMouseMoving = (event: MouseEvent) => {
			if (this.moving) {
				const x = event.clientX;
				const [value, blockLeft] = calcParameters(x);
				setBlockLeft(blockLeft);
				setOpacity(value);
				this.updateWidget(undefined, value, false);
			}
		};

		const handleMouseUp = () => {
			this.moving = false;
			window.removeEventListener("mousemove", handleMouseMoving);
			window.removeEventListener("mouseup", handleMouseUp);
			// record history
			if (this._initialOpacity !== this.getText()["opacity"]) {
				const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
				history.registerAction();
			}
		};

		return (
			<div
				style={{
					display: "inline-flex",
					justifyContent: "flex-end",
					flexDirection: "column",
				}}
			>
				<form
					onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
						this.updateWidget(event, opacity);
						setOpacity(parseFloat(this.getText()["opacity"]));
					}}
					style={this.getFormStyle()}
				>
					<div>Opacity:</div>
					<input
						style={{ ...this.getInputStyle(), width: "65.6%" }}
						type="number"
						name="opacity"
						value={opacity}
						step="any"
						onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
							const newVal = parseFloat(event.target.value);
							// from 0 to 1
							setOpacity(isNaN(newVal) ? "" : Math.min(Math.max(newVal, 0), 1));
						}}
						// must use enter to change the value
						onBlur={() => {
							if (parseFloat(this.getText()["opacity"]) !== opacity) {
								setOpacity(parseFloat(this.getText()["opacity"]));
							}
						}}
					/>
				</form>
				<div style={{ display: "inline-flex", justifyContent: "flex-end", width: "100%" }}>
					<div
						ref={elementRef}
						style={{
							width: "70%",
							height: "15px",
							display: "inline-flex",
							position: "relative",
							justifyContent: "center",
							alignItems: "center",
						}}
						onMouseDown={(event: React.MouseEvent) => handleMouseDown(event)}
					>
						<div
							style={{
								display: "inline-flex",
								border: "solid 1px rgba(100,100,100,1)",
								width: "100%",
								height: "80%",
								borderRadius: "2px",
								alignItems: "center",
								justifyContent: "center",
							}}
						>
							<img
								src={`${getBasePath()}/webpack/resources/webpages/opacity-bar.png`}
								style={{
									width: "100%",
									height: "100%",
									objectFit: "fill",
								}}
							></img>
						</div>
						<div
							style={{
								position: "absolute",
								width: "10px",
								height: "100%",
								border: "solid",
								borderWidth: "1px",
								borderColor: "rgba(100, 100, 100, 1)",
								left: blockLeft,
								top: "-1px",
								borderRadius: "2px",
								backgroundColor: "white",
							}}
						></div>
					</div>
				</div>
			</div>
		);
	};

	/**
	 * Moving the block passes false for recordHistory: the undo step is stored when the mouse button is released.
	 */
	updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined, recordHistory: boolean = true) => {
		event?.preventDefault();

		if (typeof propertyValue !== "number" || isNaN(propertyValue) || propertyValue === this.getText()["opacity"]) {
			return;
		}
		this.getText()["opacity"] = propertyValue;
		commitSidebarEdit(this.getWidgetKey(), recordHistory);
	};
}
