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

export class ActionHistory {
	private _displayWindowClient: DisplayWindowClient;
	private _modified = false;

	/**
	 * Per-action patch sets.
	 * `_patchSets[0]` is always empty — it is the baseline sentinel.
	 * `_patchSets[i]` for i ≥ 1 holds the widget diffs going from state i-1 → state i.
	 */
	private _patchSets: PatchSet[] = [];

	/** Current position within `_patchSets`. -1 when history is empty. */
	private _currentIndex = -1;

	/**
	 * The fully-materialized TDL at `_currentIndex`.
	 * Unchanged widgets are shared across successive snapshots.
	 */
	private _currentMaterialized: type_tdl | undefined = undefined;

	constructor(displayWindowClient: DisplayWindowClient) {
		this._displayWindowClient = displayWindowClient;
	}

	// -------------------- tdl -----------------------------

	/**
	 * Register an undoable action. Diffs the current display TDL against the
	 * previous snapshot. Store changed widgets and any change in layer order.
	 */
	registerAction = (isInit: boolean = false) => {
		const oldModified = this.getModified();
		if (isInit) {
			this.setModified(false);
		} else {
			this.setModified(true);
		}
		if (oldModified !== this.getModified()) {
			this.getDisplayWindowClient().updateWindowTitle();
		}

		// Truncate the redo stack (all entries after current position)
		this._patchSets.splice(this._currentIndex + 1);
		this._currentIndex++;

		const newTdl = this.getDisplayWindowClient().getDisplayWindowFile().generateTdl() as type_tdl;

		if (this._currentMaterialized === undefined) {
			// Baseline: no previous state to diff against — push empty sentinel
			this._patchSets.push({ widgets: [] });
		} else {
			const patches: WidgetPatch[] = [];
			const before = Object.keys(this._currentMaterialized);
			const after = Object.keys(newTdl);
			const prevKeys = new Set(before);
			const newKeys = new Set(after);

			for (const key of newKeys) {
				if (!prevKeys.has(key)) {
					// Widget was added
					patches.push({ widgetKey: key, before: null, after: newTdl[key] });
				} else if (
					JSON.stringify(newTdl[key]) !==
					JSON.stringify(this._currentMaterialized[key])
				) {
					// Widget was modified
					patches.push({
						widgetKey: key,
						before: this._currentMaterialized[key],
						after: newTdl[key],
					});
				}
			}
			for (const key of prevKeys) {
				if (!newKeys.has(key)) {
					// Widget was deleted
					patches.push({
						widgetKey: key,
						before: this._currentMaterialized[key],
						after: null,
					});
				}
			}

			const reordered = before.length !== after.length || before.some((key, i) => key !== after[i]);
			this._patchSets.push({ widgets: patches, order: reordered ? { before, after } : undefined });
			Log.info(
				`Register action ... ${patches.length} widget(s) changed, history depth: ${this._currentIndex + 1}`
			);
		}

		this._currentMaterialized = newTdl;
	};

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
		this._patchSets = [];
		this._currentMaterialized = undefined;
	};

	// ---------------------- getters --------------------------

	getDisplayWindowClient = () => {
		return this._displayWindowClient;
	};

	getCurrentTdlIndex = () => {
		return this._currentIndex;
	};

	getModified = () => {
		return this._modified;
	};

	setModified = (newStatus: boolean) => {
		this._modified = newStatus;
	};
}
