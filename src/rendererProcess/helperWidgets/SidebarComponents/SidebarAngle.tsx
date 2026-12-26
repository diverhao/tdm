import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import * as GlobalMethods from "../../../common/GlobalMethods";

// the slider: width of the block that can be moved [px], and the values at its two ends
const blockWidth = 10;
const valueMin = 0;
const valueMax = 360;

/**
 * Represents the angle in the sidebar.
 */
export class SidebarAngle extends SidebarComponent {
	moving: boolean = false;
	private _initialTransform: string = "";

	_Element = () => {
		// empty while there is no number in the input box
		const [angle, setAngle] = React.useState<number | "">(GlobalMethods.parseCSSAngle(this.getStyle().transform));

		this._updateFromWidget = (propertyValue: number) => {
			setAngle(propertyValue);
		};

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
				return [(Math.round((value * 360) / (valueMax - valueMin)) * (valueMax - valueMin)) / 360, blockLeft];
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
				const blockLeft =
					((barWidth - blockWidth) * (GlobalMethods.parseCSSAngle(this.getStyle().transform) - valueMin)) / (valueMax - valueMin);
				setBlockLeft(blockLeft);
			}
		});

		const handleMouseDown = (event: React.MouseEvent) => {
			this._initialTransform = this.getStyle()["transform"];
			const x = event.clientX;
			const [value, blockLeft] = calcParameters(x);
			this.moving = true;
			window.addEventListener("mousemove", handleMouseMoving);
			window.addEventListener("mouseup", handleMouseUp);
			setBlockLeft(blockLeft);
			setAngle(value);
			this.updateWidget(undefined, value, false);
		};

		const handleMouseMoving = (event: MouseEvent) => {
			if (this.moving) {
				const x = event.clientX;
				const [value, blockLeft] = calcParameters(x);
				setBlockLeft(blockLeft);
				setAngle(value);
				this.updateWidget(undefined, value, false);
			}
		};

		const handleMouseUp = () => {
			this.moving = false;
			window.removeEventListener("mousemove", handleMouseMoving);
			window.removeEventListener("mouseup", handleMouseUp);
			// record history
			if (this._initialTransform !== this.getStyle()["transform"]) {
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
						this.updateWidget(event, angle);
						setAngle(GlobalMethods.parseCSSAngle(this.getStyle().transform));
					}}
					style={this.getFormStyle()}
				>
					<div>Angle:</div>
					<input
						style={this.getInputStyle()}
						type="number"
						name="angle"
						value={angle}
						min="0"
						max="360"
						onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
							const newVal = parseInt(event.target.value);
							setAngle(isNaN(newVal) ? "" : Math.min(Math.max(newVal, 0), 360));
						}}
						// must use enter to change the value
						onBlur={() => {
							const orig = GlobalMethods.parseCSSAngle(this.getStyle().transform);
							if (orig !== angle) {
								setAngle(orig);
							}
						}}
					/>
				</form>

				<div style={{ display: "inline-flex", justifyContent: "flex-end", width: "100%" }}>
					<div
						ref={elementRef}
						style={{
							width: "74%",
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
								flexDirection: "row",
								justifyContent: "space-between",
								alignItems: "center",
								border: "solid 1px rgba(0,0,0,1)",
								width: "100%",
								height: "80%",
								borderRadius: "2px",
								fontSize: "10px",
							}}
						>
							<div>0&deg;</div>
							<div>180&deg;</div>
							<div>360&deg;</div>
						</div>
						<div
							style={{
								position: "absolute",
								width: "10px",
								height: "100%",
								border: "solid",
								borderWidth: "1px",
								borderColor: "black",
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

		if (typeof propertyValue !== "number" || isNaN(propertyValue)) {
			return;
		}

		const oldValStr = this.getStyle()["transform"];
		const newValStr = GlobalMethods.replaceCSSAngle(propertyValue, oldValStr);

		if (oldValStr === newValStr) {
			return;
		}
		this.getStyle()["transform"] = newValStr;
		commitSidebarEdit(this.getWidgetKey(), recordHistory);
	};
}
