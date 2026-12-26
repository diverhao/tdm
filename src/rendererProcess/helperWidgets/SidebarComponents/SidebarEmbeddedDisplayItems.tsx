import { SidebarComponent } from "./SidebarComponent";
import * as React from "react";
import { EmbeddedDisplay } from "../../widgets/EmbeddedDisplay/EmbeddedDisplay";
import { getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarEmbeddedDisplayItem } from "./SidebarEmbeddedDisplayItem";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import path from "path";
import { ElementButton } from "../SharedElements/MacrosTable";
import { EmbeddedDisplaySidebar } from "../../widgets/EmbeddedDisplay/EmbeddedDisplaySidebar";

export class SidebarEmbeddedDisplayItems extends SidebarComponent {
	_members: SidebarEmbeddedDisplayItem[] = [];
	_forceUpdate: any;

	constructor(sidebar: BaseWidgetSidebar) {
		super(sidebar);
		const mainWidget = this.getMainWidget() as EmbeddedDisplay;
		for (let ii = 0; ii < mainWidget.getDisplays().length; ii++) {
			this._members.push(new SidebarEmbeddedDisplayItem(this, ii));
		}
	}

	_Element = () => {
		const [, forceUpdate] = React.useState({});

		this._forceUpdate = () => {
			forceUpdate({});
		};

        this._updateFromWidget = (propertyValue: string) => {
            const sidebar = this.getSidebar() as EmbeddedDisplaySidebar;
            const beingUpdatedItemIndex = sidebar.beingUpdatedItemIndex;
            const member = this.getMembers()[beingUpdatedItemIndex];
            if (member !== undefined && member instanceof SidebarEmbeddedDisplayItem) {
                member._updateFromWidget(propertyValue);
            }
        }

		return (
			<>
				<this._BlockTitle>
					<div
						style={{
							display: "inline-flex",
							flexDirection: "row",
							justifyContent: "space-between",
							width: "100%",
						}}
					>
						<b>Displays {`(${this.getMembers().length})`}</b>

						<ElementButton
							onClick={(event) => {
								this.updateWidgetAppendItem(event);
							}}
						>
							<img
								src={`${getBasePath()}/webpack/resources/webpages/add-symbol.svg`}
								style={{
									width: "60%",
									height: "60%",
								}}
							></img>
						</ElementButton>
						<ElementButton
							onClick={(event) => {
								this.updateWidgetAppendItem(event, true);
							}}
						>
							<img
								src={`${getBasePath()}/webpack/resources/webpages/add-symbol.svg`}
								style={{
									width: "60%",
									height: "60%",
								}}
							></img>
							<img
								src={`${getBasePath()}/webpack/resources/webpages/web-symbol.svg`}
								style={{
									width: "60%",
									height: "60%",
								}}
							></img>
						</ElementButton>
					</div>
				</this._BlockTitle>
				<this._BlockBody>
					<div
						style={{
							display: "inline-flex",
							flexDirection: "column",
							position: "relative",
						}}
					>
						{this.getMembers().map((member: SidebarEmbeddedDisplayItem) => {
							return member.getElement();
						})}
					</div>
				</this._BlockBody>
			</>
		);
	};

	_BlockTitle = this.getSidebar()._BlockTitle;

	updateWidgetAppendItem = (event: React.SyntheticEvent | null | undefined, isWebpage: boolean = false) => {
		if (event) {
			event.preventDefault();
		}
		const mainWidget = this.getMainWidget() as EmbeddedDisplay;

		const newIndex = mainWidget.getDisplays().length;
		mainWidget.getDisplays().push({
			tdlFileName: isWebpage ? path.join("../../../webpack/resources/tdls/blank.html") : "",
			name: `Display-${newIndex}`,
			macros: [["A", "a"]],
			isWebpage,
		});

        this.getMembers().push(new SidebarEmbeddedDisplayItem(this, newIndex));

        mainWidget.selectTab(newIndex);

		this._forceUpdate();

		commitSidebarEdit(mainWidget.getWidgetKey());
	};

	// no need to update widget from this sidebar component
	updateWidget = () => { };

	getMembers = () => {
		return this._members;
	};
}
