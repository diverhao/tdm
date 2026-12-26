import { BaseWidget } from "../../widgets/BaseWidget/BaseWidget";
import * as React from "react";
import { v4 as uuidv4 } from "uuid";
import type { BaseWidgetRule, type_rule_tdl } from "./BaseWidgetRule";
import { SidebarBlockBody, SidebarBlockTitle } from "../../helperWidgets/SharedElements/SidebarBlocks";
import { ElementButton } from "../../helperWidgets/SharedElements/MacrosTable";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import type { EmbeddedDisplay } from "../EmbeddedDisplay/EmbeddedDisplay";
import { type_base_widget_tdl } from "../../../common/types/type_widget_tdl";

export type type_rules_tdl = type_rule_tdl[];

/** The rules of one widget, and their block in the sidebar. */
export class BaseWidgetRules {
	_mainWidget: BaseWidget;
	_rulesTdl: type_rules_tdl;
	_rules: BaseWidgetRule[] = [];

	_RuleClass: new (index: number, rules: BaseWidgetRules) => BaseWidgetRule;

	// defined when the rules are shown in the sidebar
	_forceUpdate: (() => void) | undefined;
	_showContents: boolean = false;

	constructor(
		baseWidget: BaseWidget,
		widgetTdl: type_base_widget_tdl,
		RuleClass: new (index: number, rules: BaseWidgetRules) => BaseWidgetRule
	) {
		this._mainWidget = baseWidget;
		this._rulesTdl = widgetTdl["rules"];
		this._RuleClass = RuleClass;
		this.initRules();
	}

	// ------------------- add, remove and move rules -------------------

	initRules = () => {
		for (let ii = 0; ii < this.getRulesTdl().length; ii++) {
			const newRule = new this._RuleClass(ii, this);
			this.getRules().push(newRule);
		}
	};

	addRule = () => {
		const newRuleTdl = this.generateNewRuleTdl();
		this.getRulesTdl().push(newRuleTdl);
		const newRule = new this._RuleClass(this.getRulesTdl().length - 1, this);
		newRule.renewRuleComponent(true);
		this.getRules().push(newRule);
		this.registerAction();
	};

	generateNewRuleTdl = (): type_rule_tdl => {
		return {
			id: uuidv4(),
			boolExpression: "true",
			propertyName: "X",
			propertyValue: "42",
		};
	};

	removeRule = (index: number) => {
		this.getRulesTdl().splice(index, 1);
		this.getRules().splice(index, 1);
		for (let ii = index; ii < this.getRules().length; ii++) {
			this.getRules()[ii].setIndex(ii);
		}
		this.registerAction();
		this._forceUpdate?.();
	};

	moveUpRule = (index: number) => {
		this.swapWithNextRule(index - 1);
	};

	moveDownRule = (index: number) => {
		this.swapWithNextRule(index);
	};

	private swapWithNextRule = (index: number) => {
		const rulesTdl = this.getRulesTdl();
		if (index < 0 || index >= rulesTdl.length - 1) {
			return;
		}
		[rulesTdl[index], rulesTdl[index + 1]] = [rulesTdl[index + 1], rulesTdl[index]];
		const rules = this.getRules();
		[rules[index], rules[index + 1]] = [rules[index + 1], rules[index]];
		rules[index].setIndex(index);
		rules[index + 1].setIndex(index + 1);
		this.registerAction();
		this._forceUpdate?.();
	};

	/**
	 * Store an undo step for a change of the rules, and mark the display as modified
	 */
	registerAction = () => {
		g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
	};

	// -------------------- rules in operating mode --------------------

	activate = () => {
		for (let rule of this.getRules()) {
			rule.parseBoolExpression();
			rule.parsePropertyValue();
		}
	};

	deactivate = () => {
		for (let rule of this.getRules()) {
			rule.resetStuff();
		}
	};

	getValues = (): { style: Record<string, any>; text: Record<string, any> } => {
		let style = {};
		let text = {};
		for (let rule of this.getRules()) {
			const value = rule.getValue();
			if (value === undefined) {
				continue;
			}
			if (value["style"] !== undefined) {
				style = { ...style, ...value["style"] };
			} else if (value["text"] !== undefined) {
				text = { ...text, ...value["text"] };
			}
		}
		const embeddedDisplayWidgetKey = this.getMainWidget().getEmbeddedDisplayWidgetKey();
		if (embeddedDisplayWidgetKey !== "") {
			const embeddedDisplay = g_widgets1.getWidget(embeddedDisplayWidgetKey) as EmbeddedDisplay | undefined;
			style = embeddedDisplay?.placeRulesStyle(style) ?? style;
		}
		return {
			style: style,
			text: text,
		};
	};

	/**
	 * Get raw channel names in the rules. <br>
	 *
	 * The channel name must be enclosed in square bracket in bool expression.
	 */
	getRawChannelNames = (): string[] => {
		const result: string[] = [];
		for (let rule of this.getRules()) {
			const tmp = rule.getRawChannelNames();
			result.push(...tmp);
		}
		return [...new Set(result)];
	};

	// ---------------------------- elements ----------------------------

	_Element = () => {
		const [, forceUpdate] = React.useState({});
		this._forceUpdate = () => {
			forceUpdate({});
		};

		const [showContents, setShowContents] = React.useState(this._showContents);

		return (
			<>
				<this._BlockTitle>
					<b>Rules ({this.getRules().length})</b>
					<div
						style={{
							display: "inline-flex",
							alignItems: "center",
							justifyContent: "center",
						}}
					>
						<ElementButton
							onClick={() => {
								this.addRule();
								this._showContents = true;
								setShowContents(true);
								forceUpdate({});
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
							style={{
								fontSize: 18,
							}}
							onClick={() => {
								this._showContents = !showContents;
								setShowContents(!showContents);
							}}
						>
							{showContents ? <>&#9663;</> : <>&#9657;</>}
						</ElementButton>
					</div>
				</this._BlockTitle>
				{showContents ? this.ElementBody() : null}
			</>
		);
	};

	ElementBody = () => {
		return (
			<this._BlockBody>
				{this.getRules().map((rule: BaseWidgetRule) => rule.getElement())}
			</this._BlockBody>
		);
	};

	_BlockBody = SidebarBlockBody;

	_BlockTitle = SidebarBlockTitle;

	getElement = () => {
		return <this._Element></this._Element>;
	};

	// ---------------------------- getters ----------------------------

	getRulesTdl = (): type_rules_tdl => {
		return this._rulesTdl;
	};

	getRules = () => {
		return this._rules;
	};

	getMainWidget = () => {
		return this._mainWidget;
	};
}
