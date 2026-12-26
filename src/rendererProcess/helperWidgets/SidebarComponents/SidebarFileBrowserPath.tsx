import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";

/**
 * Represents the path of a File Browser in the sidebar.
 */
export class SidebarFileBrowserPath extends SidebarComponent {
	_Element = () => {
		const [path, setPath] = React.useState<string>(this.getText()["path"]);

		return (
			<form
				onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
					this.updateWidget(event, path);
				}}
				style={this.getFormStyle()}
			>
				<this._ElementInputLabel
					value={path}
					setValue={setPath}
					readableText={"Path"}
					updater={(newValue: string) => { this.updateWidget(undefined, newValue) }}
				>
					Path:
				</this._ElementInputLabel>
				<input
					style={{ ...this.getInputStyle(), width: "65.6%" }}
					type="string"
					name="text"
					value={path}
					onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
						const newVal = event.target.value;
						setPath(newVal);
					}}
					// must use enter to change the value
					onBlur={() => {
						const orig = this.getText()["path"];
						if (orig !== path) {
							setPath(orig);
						}
					}}
				/>
			</form>
		);
	};

	updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
		event?.preventDefault();

		const oldVal = this.getText()["path"];

		if (propertyValue === oldVal) {
			return;
		} else {
			this.getText()["path"] = propertyValue;
		}

		commitSidebarEdit(this.getWidgetKey());
	};
}
