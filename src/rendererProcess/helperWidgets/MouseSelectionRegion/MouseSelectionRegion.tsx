import * as React from "react";
import { g_widgets1, calcSidebarWidth, getMouseEventClientX, getMouseEventClientY, getScrollLeft, getScrollTop, getWindowHorizontalScrollBarWidth, getWindowVerticalScrollBarWidth } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../Root/Root";
import { BaseWidget } from "../../widgets/BaseWidget/BaseWidget";
import { Group } from "../../widgets/Group/Group";
import { rendererWindowState } from "../../windows/DisplayWindow/WindowState";
import { type_MouseSelectionRegion_tdl } from "../../../common/types/type_widget_tdl";
import { calcRotatedSize } from "../../global/PlotHelpers";

export class MouseSelectionRegion {
	// level-1 properties in tdl
	private _style: Record<string, any>;
	private _widgetKey: string;
	// initial mouse pointer positions
	private readonly _left0: number;
	private readonly _top0: number;

	constructor(widgetTdl: Record<string, any>) {
		this._widgetKey = widgetTdl.widgetKey;
		// copy
		this._style = { ...widgetTdl.style };

		this._left0 = this._style.left;
		this._top0 = this._style.top;
		this.startListeners();
	}

	// ---------------------- events ---------------------------------

	startListeners = () => {
		window.addEventListener("mousemove", this._handleMouseMove);
		window.addEventListener("mouseup", this._handleMouseUp);
	};

	stopListeners = () => {
		window.removeEventListener("mousemove", this._handleMouseMove);
		window.removeEventListener("mouseup", this._handleMouseUp);
	};

	// when mouse moves:
	// (1) calculate the new "mouse selection region" dimension, and write them to this._style
	//     the boundary of canvas is included
	// (2) update "mouse selection region" appearance
	// (3) update widgets appearance according to the new "mouse selection region" dimension
	private _handleMouseMove = (event: MouseEvent) => {
		event.preventDefault();
		if (event.buttons === 0) {
			// the page has not seen the release
			this.finish();
		} else {
			this._resize(event);
		}
	};

	private _resize = (event: MouseEvent) => {
		if (g_widgets1.getRendererWindowStatus() !== rendererWindowState.selectingWidget) {
			return;
		}
		// (1)
		const newX = Math.min(getMouseEventClientX(event), getScrollLeft() + window.innerWidth - calcSidebarWidth() - getWindowVerticalScrollBarWidth());
		const newY = Math.min(getMouseEventClientY(event), getScrollTop() + window.innerHeight - getWindowHorizontalScrollBarWidth());
		this._style.top = Math.min(newY, this._top0);
		this._style.left = Math.min(newX, this._left0);
		this._style.width = Math.abs(newX - this._left0);
		this._style.height = Math.abs(newY - this._top0);

		// (2)
		g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
		// (3)
		this._updateSelection();
	};

	// the release can be at another position than the last movement
	private _handleMouseUp = (event: MouseEvent) => {
		event.preventDefault();
		if ((event.buttons & 1) !== 0) {
			// another button was released, the selection goes on
			return;
		}
		this._resize(event);
		this.finish();
	};

	// when mouse button up, or when the Esc key gives up the selection:
	// (1) change window status to "editing"
	// (2) remove the "mouse selection region" object in Widgets with its listeners, and flush (so that the "mouse selection region" disappears)
	finish = () => {
		// (1)
		// the display may have started to run while the mouse button was down
		if (g_widgets1.getRendererWindowStatus() === rendererWindowState.selectingWidget) {
			g_widgets1.setRendererWindowStatus(rendererWindowState.editing);
		}
		// (2)
		g_widgets1.removeMouseSelectionRegion();
	};

	// ------------------------ elements -------------------------------

	private _Element = () => {
		React.useEffect(() => {
			g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());
		});
		return <div style={{ ...this._style }}></div>;
	};

	getElement = (): React.JSX.Element => {
		return <this._Element key={this.getWidgetKey()}></this._Element>;
	};

	// ----------------------- getters -----------------------------

	getStyle = (): Record<string, any> => {
		return this._style;
	};

	getWidgetKey = (): string => {
		return this._widgetKey;
	};

	// ------------------------ tdl -------------------------------
	private static _defaultTdl: type_MouseSelectionRegion_tdl = {
		type: "MouseSelectionRegion",
		widgetKey: "MouseSelectionRegion",
		key: "MouseSelectionRegion",
		style: {
			position: "absolute",
			left: 80,
			top: 80,
			width: `0px`,
			height: `0px`,
			backgroundColor: `#7fffd4`,
			border: "dashed",
			opacity: 0.5,
			borderColor: "black",
			borderWidth: "1px",
			// prevent oversize
			boxSizing: "border-box",
		},
	};

	static generateDefaultTdl = (): type_MouseSelectionRegion_tdl => {
		return structuredClone(MouseSelectionRegion._defaultTdl);
	};

	// ---------------------- helper methods -----------------------

	/**
	 * Whether the widget is completely inside this region, also when it touches the edge: the region cannot begin outside
	 * of the display. A rotated widget turns around its center.
	 */
	private _contains = (widget: BaseWidget): boolean => {
		const region = this.getStyle();
		const { left, top, width, height, transform } = widget.getStyle();
		const [rotatedWidth, rotatedHeight] = calcRotatedSize(width, height, transform);
		const rotatedLeft = left + (width - rotatedWidth) / 2;
		const rotatedTop = top + (height - rotatedHeight) / 2;
		const roundingError = 1e-6;
		return region.left <= rotatedLeft + roundingError && region.top <= rotatedTop + roundingError
			&& region.left + region.width >= rotatedLeft + rotatedWidth - roundingError
			&& region.top + region.height >= rotatedTop + rotatedHeight - roundingError;
	};

	/**
	 * Select the widgets inside this region and deselect the others.
	 *
	 * Widgets in the same group (the outermost group counts) are selected only together.
	 */
	private _updateSelection = () => {
		let selectionChanged = false;
		const groupedWidgets = new Map<string, BaseWidget[]>();
		const selectedGroupNames = new Set<string>();

		for (const widget of g_widgets1.getWidgets2().values()) {
			if (!(widget instanceof BaseWidget)) {
				continue;
			}

			const topGroupName = widget.getTopGroupName();
			if (topGroupName !== undefined) {
				const members = groupedWidgets.get(topGroupName) ?? [];
				members.push(widget);
				groupedWidgets.set(topGroupName, members);
				continue;
			}

			// a widget on a closed Group tab cannot be seen, it follows its Group
			if (widget.isHidden()) {
				continue;
			}

			const isInside = this._contains(widget);
			if (isInside !== widget.isSelected()) {
				// do not flush, flush all widgets at the end
				if (isInside) {
					widget.simpleSelect(false);
				} else {
					widget.simpleDeselect(false);
				}
				selectionChanged = true;
			}
		}

		for (const [topGroupName, members] of groupedWidgets) {
			// the members that can be seen decide, the others follow them
			const visibleMembers = members.filter(member => !member.isHidden());
			if (visibleMembers.length === 0) {
				continue;
			}
			const isInside = visibleMembers.every(this._contains);
			if (isInside) {
				selectedGroupNames.add(topGroupName);
			}
			if (isInside !== visibleMembers[0].isSelected()) {
				members.forEach(member => isInside ? member.simpleSelect(false) : member.simpleDeselect(false));
				selectionChanged = true;
			}
		}

		if (selectionChanged) {
			this._updateHiddenGroupMembers(selectedGroupNames);
			// do not flush yet, wait to the end
			g_widgets1.updateSidebar(false);
		}
		g_flushWidgets();
	};

	/**
	 * The widgets on the closed tabs of a selected Group are selected too, otherwise they stay behind when it is moved.
	 *
	 * @param selectedGroupNames the groups that the user made and that are selected, with their widgets on closed tabs
	 */
	private _updateHiddenGroupMembers = (selectedGroupNames: ReadonlySet<string>) => {
		const memberKeys = new Set<string>();
		const selectedMemberKeys = new Set<string>();
		for (const group of g_widgets1.getWidgets2().values()) {
			if (!(group instanceof Group) || group.isHidden()) {
				continue;
			}
			for (const widgetKey of group.getMemberKeys()) {
				memberKeys.add(widgetKey);
				// a Group inside another one can be selected alone
				if (group.isSelected()) {
					selectedMemberKeys.add(widgetKey);
				}
			}
		}
		for (const widgetKey of memberKeys) {
			const member = g_widgets1.getBaseWidget(widgetKey);
			if (!member?.isHidden()) {
				continue;
			}
			const topGroupName = member.getTopGroupName();
			if (selectedMemberKeys.has(widgetKey) || (topGroupName !== undefined && selectedGroupNames.has(topGroupName))) {
				member.simpleSelect(false);
			} else {
				member.simpleDeselect(false);
			}
		}
	};
}
