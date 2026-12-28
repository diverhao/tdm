import type { DisplayWindowClient } from "../windows/DisplayWindow/DisplayWindowClient";
import type { type_tdl } from "../../common/GlobalVariables";
import { Log } from "../../common/Log";
import { g_widgets1 } from "../global/GlobalVariables";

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

/**
 * What was sent to be saved. This is the content of the position `index`, or `tdl`: a running display can have changes
 * without an undo step, for example the saved values of a PV Table. Then `index` is the position before them.
 */
type type_save = { index: number, tdl?: type_tdl };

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
	 * What was sent to be saved, by the number of the request. The user can go on editing and saving while a file
	 * dialog is open. A request is not here any more if its content was cut off the history.
	 */
	private readonly _savesInProgress = new Map<number, type_save>();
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
	 *
	 * @param isSaved whether the file has this content
	 * @param newTdl by default the present display
	 */
	registerAction = (isSaved: boolean = false, newTdl: type_tdl = this.generateTdl()) => {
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
		for (const [saveId, { index, tdl }] of this._savesInProgress) {
			if (tdl !== undefined && index === this._currentIndex && this.compare(tdl, newTdl) === undefined) {
				// the new step has what was sent
				this._savesInProgress.set(saveId, { index: index + 1 });
			} else if (tdl !== undefined || index > this._currentIndex) {
				this._savesInProgress.delete(saveId);
			}
		}
		this._patchSets.push(change);
		this._currentIndex++;
		this._currentMaterialized = newTdl;
		Log.info(`Register action ... ${change.widgets.length} widget(s) changed, history depth: ${this._currentIndex + 1}`);

		if (isSaved) {
			this.markAsSaved();
		}
		// the title can have macros of the Canvas
		const macrosOf = (widgetTdl: Record<string, any> | null) => JSON.stringify(widgetTdl?.macros);
		const hasNewMacros = change.widgets.some(({ widgetKey, before, after }) => widgetKey === "Canvas" && macrosOf(before) !== macrosOf(after));
		if (oldModified !== this.getModified() || hasNewMacros) {
			this.getDisplayWindowClient().updateWindowTitle();
		}
	};

	/**
	 * Whether a widget has another definition than in the present entry.
	 *
	 * @param ignoredField a change of this field alone does not count
	 */
	isWidgetChanged = (widgetKey: string, widgetTdl: Record<string, any>, ignoredField?: string): boolean => {
		const registeredTdl = this._currentMaterialized?.[widgetKey];
		if (registeredTdl === undefined) return false;
		const ignored = ignoredField === undefined ? {} : { [ignoredField]: widgetTdl[ignoredField] };
		return !isSameWidget({ ...registeredTdl, ...ignored }, widgetTdl);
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
	 * The display is sent to the main process, which writes it to the file.
	 *
	 * @param tdl what is sent
	 *
	 * @returns the number of this request, for finishSaving(). A request that the user cancels is never finished.
	 */
	startSaving = (tdl: type_tdl): number => {
		const hasUndoStep = this._currentMaterialized === undefined || this.compare(this._currentMaterialized, tdl) === undefined;
		this._lastSaveId++;
		this._savesInProgress.set(this._lastSaveId, { index: this._currentIndex, tdl: hasUndoStep ? undefined : tdl });
		return this._lastSaveId;
	};

	/** The content of this request has been written to the file. It is not in the history if it was cut off. */
	finishSaving = (saveId: number) => {
		const save = this._savesInProgress.get(saveId);
		this._savesInProgress.delete(saveId);
		if (save?.tdl === undefined) {
			this._savedIndex = save?.index;
		} else if (save.index === this._currentIndex && (!g_widgets1.isEditing() || this.compare(save.tdl, this.generateTdl()) === undefined)) {
			// Without a step of its own this would look like an unsaved change when the display is edited again. A running display
			// can have newer changes by now, they are not in the file. In editing mode the window can have another size than in
			// the last step, because it was resized before that.
			this.registerAction(true, save.tdl);
		} else {
			// The user has undone or redone something since then, or has taken the changes back before the display was edited
			// again. No step has this content.
			this._savedIndex = undefined;
		}
	};

	/** The content of this request will not be written. */
	cancelSaving = (saveId: number) => {
		this._savesInProgress.delete(saveId);
	};

	// ---------------------------- getters ----------------------------

	private generateTdl = () => {
		return this.getDisplayWindowClient().getDisplayWindowFile().generateTdl(this._currentMaterialized) as type_tdl;
	};

	getDisplayWindowClient = () => {
		return this._displayWindowClient;
	};

	getCurrentTdlIndex = () => {
		return this._currentIndex;
	};
}
