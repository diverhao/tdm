import type { DisplayWindowClient } from "../windows/DisplayWindow/DisplayWindowClient";
import type { type_tdl } from "../../common/GlobalVariables";
import { Log } from "../../common/Log";

/**
 * Describes what changed for a single widget between two history entries.
 * - `before === null`: the widget was newly added in this action (did not exist before).
 * - `after  === null`: the widget was deleted in this action.
 * - both non-null:     the widget was modified.
 */
type WidgetPatch = {
	widgetKey: string;
	before: type_tdl[string] | null;
	after: type_tdl[string] | null;
};

type PatchSet = {
	widgets: WidgetPatch[];
	// Key order is the stacking order. Only structural changes need this data.
	order?: { before: string[]; after: string[] };
};

/**
 * Some parts of a definition change without an edit: which widgets are visible depends on the open
 * tab of their Group, and Groups and Repeaters name their members differently in each session.
 */
const withoutViewState = (widgetTdl: Record<string, any>) => ({
	...widgetTdl,
	style: { ...widgetTdl.style, display: undefined },
	// an ErrorBox keeps what the file has, it need not be a list
	groupNames: Array.isArray(widgetTdl.groupNames)
		? widgetTdl.groupNames.filter((name: unknown) => !/^(group_widget|repeater)_group_/.test(`${name}`)) : widgetTdl.groupNames,
});

export const isSameWidget = (a: Record<string, any>, b: Record<string, any>): boolean => {
	return JSON.stringify(a) === JSON.stringify(b)
		|| JSON.stringify(withoutViewState(a)) === JSON.stringify(withoutViewState(b));
};

/**
 * Mark the widgets on the closed tabs of the Groups as visible, in place. A Group hides them again when it is restored,
 * but in a step where no Group has them nothing would show them.
 */
const showGroupMembers = (tdl: type_tdl) => {
	for (const widgetTdl of Object.values(tdl)) {
		// a Group that became an ErrorBox can have anything in its definition
		const items: unknown = widgetTdl.type === "Group" ? widgetTdl.items : undefined;
		const memberKeys = Array.isArray(items) ? items.flatMap(item => item?.widgetKeys ?? []) : [];
		for (const widgetKey of memberKeys) {
			const style = tdl[widgetKey]?.style;
			if (style?.display === "none") style.display = "inline-flex";
		}
	}
};

export class ActionHistory {
	private _displayWindowClient: DisplayWindowClient;

	/**
	 * Per-action patch sets.
	 * `_patchSets[0]` is always empty — it is the baseline sentinel.
	 * `_patchSets[i]` for i ≥ 1 holds the widget diffs going from state i-1 → state i.
	 */
	private _patchSets: PatchSet[] = [];

	/** Current position within `_patchSets`. -1 when history is empty. */
	private _currentIndex = -1;

	/** The complete TDL at `_currentIndex`. A new edit is compared with it, undo and redo apply a patch set to it. */
	private _currentMaterialized: type_tdl | undefined = undefined;

	/**
	 * The position whose content is in the TDL file. `undefined` when this entry was
	 * cut off the history, then no undo or redo leads back to the saved content.
	 */
	private _savedIndex: number | undefined = -1;

	/**
	 * The positions whose content was sent to be saved, by the number of the request. The user can go on
	 * editing and saving while a file dialog is open. There is no position if its entry was cut off the history.
	 */
	private readonly _savesInProgress = new Map<number, number>();
	private _lastSaveId = 0;

	constructor(displayWindowClient: DisplayWindowClient) {
		this._displayWindowClient = displayWindowClient;
	}

	// ------------------------- undo and redo -------------------------

	/**
	 * Register an undoable action. Diffs the current display TDL against the
	 * previous snapshot. Store changed widgets and any change in layer order.
	 *
	 * Call it once after an edit is complete. If nothing changed, for example after Enter in
	 * an untouched field, it has no effect: redo and the modified mark stay as they are.
	 */
	registerAction = (isInit: boolean = false) => {
		// this can throw, so it comes before any change of the history
		const newTdl = this.getDisplayWindowClient().getDisplayWindowFile().generateTdl(this._currentMaterialized) as type_tdl;
		showGroupMembers(newTdl);

		// Baseline: no previous state to diff against — an empty sentinel
		const change = this._currentMaterialized === undefined ? { widgets: [] } : this.compare(this._currentMaterialized, newTdl);
		if (change === undefined) {
			return;
		}

		const oldModified = this.getModified();
		// Truncate the redo stack (all entries after current position)
		this._patchSets.splice(this._currentIndex + 1);
		if (this._savedIndex !== undefined && this._savedIndex > this._currentIndex) {
			this._savedIndex = undefined;
		}
		for (const [saveId, index] of this._savesInProgress) {
			if (index > this._currentIndex) {
				this._savesInProgress.delete(saveId);
			}
		}
		this._patchSets.push(change);
		this._currentIndex++;
		this._currentMaterialized = newTdl;
		Log.info(`Register action ... ${change.widgets.length} widget(s) changed, history depth: ${this._currentIndex + 1}`);

		if (isInit) {
			this.markAsSaved();
		}
		// the title can have macros of the Canvas
		const macrosOf = (widgetTdl: Record<string, any> | null) => JSON.stringify(widgetTdl?.macros);
		const hasNewMacros = change.widgets.some(({ widgetKey, before, after }) => widgetKey === "Canvas" && macrosOf(before) !== macrosOf(after));
		if (oldModified !== this.getModified() || hasNewMacros) {
			this.getDisplayWindowClient().updateWindowTitle();
		}
	};

	/** Whether a widget has another definition than in the present entry. */
	isWidgetChanged = (widgetKey: string, widgetTdl: Record<string, any>): boolean => {
		const registeredTdl = this._currentMaterialized?.[widgetKey];
		return registeredTdl !== undefined && !isSameWidget(registeredTdl, widgetTdl);
	};

	/** What changed between two states of the display, `undefined` if there is no difference. */
	private compare(oldTdl: type_tdl, newTdl: type_tdl): PatchSet | undefined {
		const patches: WidgetPatch[] = [];
		const before = Object.keys(oldTdl);
		const after = Object.keys(newTdl);

		for (const key of after) {
			if (oldTdl[key] === undefined) {
				// Widget was added
				patches.push({ widgetKey: key, before: null, after: newTdl[key] });
			} else if (!isSameWidget(oldTdl[key], newTdl[key])) {
				// Widget was modified
				patches.push({ widgetKey: key, before: oldTdl[key], after: newTdl[key] });
			}
		}
		for (const key of before) {
			if (newTdl[key] === undefined) {
				// Widget was deleted
				patches.push({ widgetKey: key, before: oldTdl[key], after: null });
			}
		}

		const reordered = before.length !== after.length || before.some((key, i) => key !== after[i]);
		if (patches.length === 0 && !reordered) {
			return undefined;
		}
		return { widgets: patches, order: reordered ? { before, after } : undefined };
	}

	private apply(current: type_tdl, change: PatchSet, side: "before" | "after"): type_tdl {
		const next = { ...current };
		for (const patch of change.widgets) {
			const value = patch[side];
			if (value === null) delete next[patch.widgetKey];
			else next[patch.widgetKey] = value;
		}
		const order = change.order?.[side];
		if (!order) return next;
		return Object.fromEntries(order.map(key => [key, next[key]])) as type_tdl;
	}

	popTdl = (): type_tdl | undefined => {
		if (this._currentIndex <= 0 || !this._currentMaterialized) return undefined;
		const change = this._patchSets[this._currentIndex];
		this._currentMaterialized = this.apply(this._currentMaterialized, change, "before");
		this._currentIndex--;
		return this._currentMaterialized;
	};

	unpopTdl = (): type_tdl | undefined => {
		if (this._currentIndex >= this._patchSets.length - 1 || !this._currentMaterialized) return undefined;
		const change = this._patchSets[this._currentIndex + 1];
		this._currentMaterialized = this.apply(this._currentMaterialized, change, "after");
		this._currentIndex++;
		return this._currentMaterialized;
	};

	clearHistory = () => {
		this._currentIndex = -1;
		this._savedIndex = -1;
		this._savesInProgress.clear();
		this._patchSets = [];
		this._currentMaterialized = undefined;
	};

	// -------------------- difference from the file --------------------

	/** Whether the display differs from its file, also after undo and redo. */
	getModified = () => {
		return this._currentIndex !== this._savedIndex;
	};

	/** The present content has been written to the file, or was read from it. */
	markAsSaved = () => {
		this._savedIndex = this._currentIndex;
	};

	/**
	 * The present content is sent to the main process, which writes it to the file.
	 *
	 * @returns the number of this request, for finishSaving(). A request that the user cancels is never finished.
	 */
	startSaving = (): number => {
		this._lastSaveId++;
		this._savesInProgress.set(this._lastSaveId, this._currentIndex);
		return this._lastSaveId;
	};

	/** The content of this request has been written to the file. It is not in the history if it was cut off. */
	finishSaving = (saveId: number) => {
		this._savedIndex = this._savesInProgress.get(saveId);
		this._savesInProgress.delete(saveId);
	};

	/** The content of this request will not be written. */
	cancelSaving = (saveId: number) => {
		this._savesInProgress.delete(saveId);
	};

	// ---------------------------- getters ----------------------------

	getDisplayWindowClient = () => {
		return this._displayWindowClient;
	};

	getCurrentTdlIndex = () => {
		return this._currentIndex;
	};
}
