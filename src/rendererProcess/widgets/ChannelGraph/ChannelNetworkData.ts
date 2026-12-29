import type { DataSet, Network, Position } from "vis-network/standalone";
import { ChannelSeverity } from "../../../common/Epics";
import { lazyVisNetwork } from "../../lazy/lazyLibraries";

const borderWidth = 2;

const alarmColors: Record<ChannelSeverity, string> = {
    [ChannelSeverity.NO_ALARM]: "rgba(25, 218, 0, 0)",
    [ChannelSeverity.MINOR]: "rgba(255,128,0,1)",
    [ChannelSeverity.MAJOR]: "rgba(255,0,0,1)",
    [ChannelSeverity.INVALID]: "rgba(255,0,255,1)",
    [ChannelSeverity.NOT_CONNECTED]: "rgba(200,0,200,1)",
};

enum colors {
    inLink = "rgb(0, 128, 128)",
    outLink = "rgb(128, 0, 128)",
    fwdLink = "rgba(0,0,255,1)",
    background = "rgb(149, 204, 255)",
    highlight = "rgb(215, 68, 90)",
    dbFileNode = "rgb(177, 177, 61)",
}

export type type_linkType = "inLinks" | "outLinks" | "fwdLinks";
export type type_recordSource = "IOC" | "dbFile";

/** The value and the severity of a PV that has been connected. Without a value it is disconnected. */
export type type_nodeValue = { text: string | undefined, severity: ChannelSeverity };

type type_node = {
    id: number;
    label: string;
    /** the PV name without a field, or the whole text of a constant or a hardware address */
    name: string;
    /** such as "(calc) (Passive) (A+B)", undefined as long as the node is not expanded */
    typeText?: string;
    /** not "value", vis has its own meaning for that */
    pvValue?: type_nodeValue;
    source: type_recordSource;
    isPv: boolean;
    shape: string;
    physics: boolean;
    x?: number;
    y?: number;
};

type type_edge = {
    id?: string;
    from: number;
    to: number;
    /** the node of the record that has this link */
    recordId: number;
    label: string;
    color: { color: string, highlight: string };
    arrows: { to: { enabled: boolean, scaleFactor: number } };
};

const edgeColors: Record<type_linkType, string> = {
    inLinks: colors.inLink,
    outLinks: colors.outLink,
    fwdLinks: colors.fwdLink,
};

/** The first line is the name, then the type and the value as far as they are known. */
const createLabel = ({ name, typeText, pvValue }: Pick<type_node, "name" | "typeText" | "pvValue">) => {
    return [name, typeText, pvValue?.text].filter(line => line !== undefined).join("\n");
};

const createStyle = ({ source, pvValue }: Pick<type_node, "source" | "pvValue">) => {
    if (pvValue === undefined) {
        return {
            borderWidth: 0,
            borderWidthSelected: 0,
            color: {
                background: source === "IOC" ? colors.background : colors.dbFileNode,
                highlight: { background: colors.highlight },
            },
        };
    }
    const border = alarmColors[pvValue.severity];
    return {
        borderWidth: borderWidth,
        borderWidthSelected: borderWidth,
        color: {
            background: colors.background,
            border: border,
            highlight: { background: colors.highlight, border: border },
        },
    };
};

/**
 * The records (nodes) and their links (edges) for the vis network. <br>
 *
 * It keeps what is known about each record, so that a label is always made from the data. A node is
 * updated only when it looks different: every update makes the network draw itself again.
 */
export class ChannelNetworkData {
    readonly nodes: DataSet<type_node, "id"> = new (lazyVisNetwork().DataSet)<type_node, "id">([]);
    readonly edges: DataSet<type_edge, "id"> = new (lazyVisNetwork().DataSet)<type_edge, "id">([]);

    private readonly _nodeIds = new Map<string, number>();
    private _lastId = 0;

    clear = () => {
        this.nodes.clear();
        this.edges.clear();
        this._nodeIds.clear();
    }

    /** Find a node by the name in its first line. */
    getNode = (name: string): type_node | undefined => {
        const id = this._nodeIds.get(name);
        return id === undefined ? undefined : this.nodes.get(id) ?? undefined;
    }

    /** Show the type of a record, the node is created if a link did not do it before. */
    expandNode = (name: string, typeText: string, source: type_recordSource, network?: Network) => {
        const node = this.getNode(name);
        if (node === undefined) {
            const position = this.rootPosition(network, Math.max(name.length, typeText.length));
            this.addNode({ name, typeText, source, isPv: true, shape: "box", ...position });
        } else {
            const pvValue = node.source === source ? node.pvValue : undefined;
            this.nodes.update({ id: node.id, shape: "box", ...this.appearance({ name, typeText, source, pvValue }) });
        }
    }

    /** New independent records stay where they are added. Use the current view and the actual dragged positions. */
    private rootPosition = (network: Network | undefined, labelLength: number): Position => {
        const height = 80; // three lines and space around the box, in canvas units
        if (!network) return { x: 0, y: height * this.nodes.length };
        const center = network.getViewPosition();
        if (this.nodes.length === 0) return center;
        const width = Math.max(140, labelLength * 8 + 24);
        const positions = Object.entries(network.getPositions()).map(([id, position]) => {
            const box = network.getBoundingBox(id);
            return { ...position, spacing: Math.max(width, (width + box.right - box.left) / 2) };
        });
        const corner = network.DOMtoCanvas({ x: 0, y: 0 });
        const dx = Math.max(0, center.x - corner.x - width / 2);
        const dy = Math.max(0, center.y - corner.y - height / 2);
        const top = Math.min(center.y + dy, network.DOMtoCanvas({ x: 0, y: 80 }).y + height / 2); // below the channel input
        // Search from the middle out. Use a finer grid as it fills up and keep the best gap if space is tight.
        const divisions = Math.max(2, Math.ceil(Math.sqrt(positions.length)));
        const offsets = [0];
        for (let i = 1; i <= divisions; i++) offsets.push(i / divisions, -i / divisions);
        let best = center, room = -1;
        for (const col of offsets) {
            for (const row of offsets) {
                const x = center.x + col * dx, y = center.y + row * dy;
                if (y < top) continue;
                const distance = positions.reduce((nearest, p) =>
                    Math.min(nearest, Math.max(Math.abs(p.x - x) / p.spacing, Math.abs(p.y - y) / height)), Infinity);
                if (distance >= 1) return { x, y };
                if (distance > room) {
                    room = distance;
                    best = { x, y };
                }
            }
        }
        return best;
    }

    /**
     * Add the target of a link and the edge to it.
     *
     * @param center where to put a new node, it is moved a bit so that new nodes do not hide each other
     */
    addLink = (
        recordName: string,
        linkType: type_linkType,
        link: { nodeName: string, isPv: boolean, edgeLabel: string },
        center: { x: number, y: number },
    ) => {
        const record = this.getNode(recordName);
        if (record === undefined) {
            return;
        }
        const target = this.getNode(link.nodeName) ?? this.addNode({
            name: link.nodeName,
            source: record.source,
            isPv: link.isPv,
            shape: "big ellipse",
            x: center.x + 100 * (Math.random() - 0.5),
            y: center.y + 100 * (Math.random() - 0.5),
        });
        const [from, to] = linkType === "inLinks" ? [target.id, record.id] : [record.id, target.id];
        this.edges.add({
            from,
            to,
            recordId: record.id,
            label: link.edgeLabel,
            color: { color: edgeColors[linkType], highlight: colors.highlight },
            arrows: { to: { enabled: true, scaleFactor: 0.5 } },
        });
    }

    /** Forget the type and links of a record before it is expanded again. */
    collapseNode = (name: string) => {
        const node = this.getNode(name);
        if (node === undefined) {
            return;
        }
        const links = this.edges.get({ filter: edge => edge.recordId === node.id });
        this.edges.remove(links);
        this.nodes.update({ id: node.id, ...this.appearance({ ...node, typeText: undefined }) });
    }

    /** Include orphaned targets from earlier refreshes that are still waiting for their replies. */
    removeUnusedNodes = (isExpanded: (name: string) => boolean) => {
        const linked = new Set<number>();
        this.edges.forEach(({ from, to }) => {
            linked.add(from);
            linked.add(to);
        });
        const unused = this.nodes.get({ filter: node => !linked.has(node.id) && !isExpanded(node.name) });
        for (const node of unused) this._nodeIds.delete(node.name);
        this.nodes.remove(unused);
    }

    /** Show the present values of PVs. A node gets no alarm border before the PV has connected once. */
    showValues = (values: Map<string, type_nodeValue>) => {
        const updates = [];
        for (const [name, pvValue] of values) {
            const node = this.getNode(name);
            if (node === undefined || (node.pvValue === undefined && pvValue.text === undefined)) {
                continue;
            }
            if (node.pvValue?.text !== pvValue.text || node.pvValue?.severity !== pvValue.severity) {
                updates.push({ id: node.id, ...this.appearance({ ...node, pvValue }) });
            }
        }
        if (updates.length > 0) {
            this.nodes.update(updates);
        }
    }

    private addNode = (fields: Omit<type_node, "id" | "label" | "physics">): type_node => {
        this._lastId++;
        const node = { ...fields, id: this._lastId, physics: false, ...this.appearance(fields) };
        this.nodes.add(node);
        this._nodeIds.set(node.name, node.id);
        return node;
    }

    /** What the network has to know when the type or the value has changed. A "physics" field here would let it rebuild its physics lists. */
    private appearance = ({ name, typeText, pvValue, source }: Pick<type_node, "name" | "typeText" | "pvValue" | "source">) => {
        return { typeText, pvValue, source, label: createLabel({ name, typeText, pvValue }), ...createStyle({ source, pvValue }) };
    }
}
