import type { DataSet } from "vis-network/standalone";
import { lazyVisNetwork } from "../../lazy/lazyLibraries";
import type { SeqStateSet } from "./SeqStateSet";

enum colors {
    background = "rgb(149, 204, 255)",
    currentState = "rgba(0, 255, 0, 1)",
    selected = "rgba(255,0,0,1)",
    leadingToSelectedState = "rgba(255,0,255,1)",
}

type type_node = {
    id: number;
    label: string;
    shape: string;
    physics: boolean;
    /** the code that is shown when the node is double-clicked */
    content: string;
    color: { background: string, highlight: string };
};

type type_edge = {
    id: number;
    from: number;
    to: number;
    label: string;
    content: string;
    arrows: { to: { enabled: boolean, scaleFactor: number } };
    selfReference?: { angle: number };
    color: { color: string, highlight: string };
};

/** The ids that are in only one of the two sets. */
const difference = (a: Set<number>, b: Set<number>) => {
    return [...[...a].filter(id => !b.has(id)), ...[...b].filter(id => !a.has(id))];
};

/**
 * The states (nodes) and transitions (edges) of a sequence program for the vis network. <br>
 *
 * It knows which of them are marked, and updates only the ones that change: every update makes the network
 * draw itself again.
 */
export class SeqNetworkData {
    readonly nodes: DataSet<type_node, "id"> = new (lazyVisNetwork().DataSet)<type_node, "id">([]);
    readonly edges: DataSet<type_edge, "id"> = new (lazyVisNetwork().DataSet)<type_edge, "id">([]);

    /** the current states and the transitions that led to them */
    private _markedNodes = new Set<number>();
    private _markedEdges = new Set<number>();
    private _selectedNode: number | undefined = undefined;

    clear = () => {
        this.nodes.clear();
        this.edges.clear();
        this._markedNodes.clear();
        this._markedEdges.clear();
        this._selectedNode = undefined;
    }

    /** Add a node for each state and an edge for each condition. */
    addStateSets = (stateSets: SeqStateSet[]) => {
        const nodes: type_node[] = [];
        const edges: type_edge[] = [];
        for (const state of stateSets.flatMap(stateSet => stateSet.getStates())) {
            nodes.push({
                id: state.getId(),
                label: state.getName(),
                shape: "big ellipse",
                physics: false,
                content: state.isEnd
                    ? "// ----- conditions that end the program -----\n\n" + state.getConditionsContentLeadingToThisState()
                    : "// ----- conditions in state " + state.getName() + " -----\n\n" + state.getContentStr() + '\n\n// ----- conditions that transition to this state -----\n\n' + state.getConditionsContentLeadingToThisState(),
                color: this.nodeColor(state.getId()),
            });
            let selfLoopCount = 0;
            for (const condition of state.getConditions()) {
                const edge: type_edge = {
                    id: condition.getId(),
                    from: state.getId(),
                    to: condition.getNextState().getId(),
                    label: condition.getBooleanFuncText(),
                    content: "// ----- state " + state.getName() + " -----\n\n" + condition.getContentStr(),
                    arrows: { to: { enabled: true, scaleFactor: 0.5 } },
                    color: { color: colors.background, highlight: colors.selected },
                };
                if (edge.from === edge.to) {
                    // slightly change the angle for each self-loop
                    edge.selfReference = { angle: (selfLoopCount * Math.PI) / 2 + selfLoopCount * 0.1 };
                    selfLoopCount++;
                }
                edges.push(edge);
            }
        }
        this.nodes.add(nodes);
        this.edges.add(edges);
    }

    /** Mark the current state and the last transition of each state set. */
    showCurrentStates = (stateSets: SeqStateSet[]) => {
        const markedNodes = new Set<number>();
        const markedEdges = new Set<number>();
        for (const stateSet of stateSets) {
            const state = stateSet.getCurrentState();
            const condition = stateSet.getPreviousCondition();
            if (state !== undefined) {
                markedNodes.add(state.getId());
            }
            if (condition !== undefined) {
                markedEdges.add(condition.getId());
            }
        }
        const changedNodes = difference(this._markedNodes, markedNodes);
        const changedEdges = difference(this._markedEdges, markedEdges);
        this._markedNodes = markedNodes;
        this._markedEdges = markedEdges;
        this.nodes.update(this.nodes.get(changedNodes).map(({ id }) => ({ id, color: this.nodeColor(id) })));
        this.updateEdgeColors(this.edges.get(changedEdges));
    }

    /** Use different colors for the transitions from the selected state and to it. */
    selectNode = (nodeId: number | undefined) => {
        this._selectedNode = nodeId;
        this.updateEdgeColors(this.edges.get());
    }

    private updateEdgeColors = (edges: type_edge[]) => {
        this.edges.update(edges.map(edge => ({ id: edge.id, color: this.edgeColor(edge) })));
    }

    private nodeColor = (id: number) => {
        return { background: this._markedNodes.has(id) ? colors.currentState : colors.background, highlight: colors.selected };
    }

    private edgeColor = ({ id, from, to }: type_edge) => {
        let highlight = colors.background;
        if (this._selectedNode === undefined || from === this._selectedNode) {
            highlight = colors.selected;
        } else if (to === this._selectedNode) {
            highlight = colors.leadingToSelectedState;
        }
        return { color: this._markedEdges.has(id) ? colors.currentState : colors.background, highlight };
    }
}
