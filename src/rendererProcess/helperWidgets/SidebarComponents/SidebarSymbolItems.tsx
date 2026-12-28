import { SidebarComponent } from "./SidebarComponent";
import * as React from "react";
import { SymbolSidebar } from "../../widgets/Symbol/SymbolSidebar";
import { getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarSymbolItem } from "./SidebarSymbolItem";
import { Symbol } from "../../widgets/Symbol/Symbol";
import { ElementButton } from "../SharedElements/MacrosTable";

export class SidebarSymbolItems extends SidebarComponent {
	_members: SidebarSymbolItem[] = [];
	_forceUpdate: any;

	constructor(sidebar: SymbolSidebar) {
		super(sidebar);
		const mainWidget = this.getMainWidget() as Symbol;
		for (let ii = 0; ii < mainWidget.getItemNames().length; ii++) {
			this._members.push(new SidebarSymbolItem(this, ii));
		}
	}

	_Element = () => {
		const [, forceUpdate] = React.useState({});

		this._forceUpdate = () => {
			forceUpdate({});
		};

        this._updateFromWidget = (propertyValue: string) => {
            const sidebar = this.getSidebar() as SymbolSidebar;
            const beingUpdatedItemIndex = sidebar.beingUpdatedItemIndex;
            const member = this.getMembers()[beingUpdatedItemIndex];
            if (member !== undefined) {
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
                            width: "100%"
						}}
					>
						<b>Items {`(${this.getMembers().length})`}</b>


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
						{this.getMembers().map((member: SidebarSymbolItem) => {
							return member.getElement();
						})}
					</div>
				</this._BlockBody>
			</>
		);
	};

    _BlockTitle = this.getSidebar()._BlockTitle;

	updateWidgetAppendItem = (event: React.SyntheticEvent | null | undefined) => {
		if (event) {
			event.preventDefault();
		}
		const mainWidget = this.getMainWidget() as Symbol;

		const names = mainWidget.getItemNames();
		const values = mainWidget.getItemValues();
		const newIndex = names.length;
		// the next number can be in use after another item was removed
		let newValue = newIndex;
		while (values.includes(newValue) || names.includes(`item-${newValue}`)) newValue++;
		names.push(`item-${newValue}`);
		values.push(newValue);
		this.getMembers().push(new SidebarSymbolItem(this, newIndex));

		this._forceUpdate();

		commitSidebarEdit(mainWidget.getWidgetKey());
	};

	// no need to update widget from this sidebar component
	updateWidget = () => { };

	getMembers = () => {
		return this._members;
	};
}
