import { Context, type_log_levels } from "epics-tca";
import { ChannelProtocol, type ChannelSample, getChannelProtocol, normalizeChannelName } from "../../common/Epics";
import { Log } from "../../common/Log";
import type { Dbd } from "../../common/Dbd";
import type { MainProcess } from "../mainProcess/MainProcess";
import { CaChannelAgent } from "./CaChannelAgent";
import { PvaChannelAgent } from "./PvaChannelAgent";
import { LocalChannelAgent } from "./LocalChannelAgent";
import { GlobalChannelAgent } from "./GlobalChannelAgent";
import { EpicsConnection } from "./EpicsConnection";

export type DisplayChannelAgent = CaChannelAgent | PvaChannelAgent | LocalChannelAgent | GlobalChannelAgent;

export interface ChannelListener {
    onData(data: ChannelSample): void;
    onDisconnect(): void;
}

type SearchAddress = [port: number, host: string];

/**
 * epics-tca 1.1.33 validates hosts before its UDP transport can parse
 * host:port. Let it validate the hosts and discover automatic broadcasts,
 * then restore the explicit ports for those hosts only.
 */
export function searchAddressList(value: unknown) {
    if (typeof value !== "string" || !value.includes(":")) return undefined;
    const ports = new Map<string, Set<number | undefined>>();
    for (const address of value.trim().split(/[\s,]+/)) {
        const match = /^([^:]+)(?::(\d+))?$/.exec(address);
        if (!match) return undefined;
        const [, host, portText] = match;
        const port = portText === undefined ? undefined : Number(portText);
        if (port !== undefined && (port < 1 || port > 65535)) return undefined;
        const choices = ports.get(host) ?? new Set<number | undefined>();
        choices.add(port);
        ports.set(host, choices);
    }
    return {
        hosts: [...ports.keys()].join(" "),
        withPorts(addresses: SearchAddress[]) {
            const result: SearchAddress[] = [];
            for (const [port, host] of addresses) {
                const choices = ports.get(host);
                if (!choices) result.push([port, host]);
                else {
                    const unique = new Set([...choices].map(choice => choice ?? port));
                    for (const target of unique) result.push([target, host]);
                }
            }
            return result;
        },
    };
}

export class ChannelAgentsManager {
    private _context?: Context;
    private readonly agents = new Map<string, DisplayChannelAgent>();
    private readonly connections = new Map<string, EpicsConnection>();

    constructor(private readonly _mainProcess: MainProcess, private readonly _dbd: Dbd) {}

    /**
     * Create and initialize the epics-tca context.
     * 
     * It is invoked only once for each main process. This method is called after the profile is selected.
     *
     * The "DO NOT SET" values in EPICS_CA_ADDR_LIST, EPICS_PVA_ADDR_LIST, EPICS_CA_NAME_SERVERS, and EPICS_PVA_NAME_SERVERS 
     * are converted to an invalid IP address 0.0.0.0.0 so that the user-defined value is ignored
     */
    createAndInitContext = async () => {
        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        if (this._context === undefined && selectedProfile !== undefined) {
            Log.info("Creating EPICS CA and PVA context");
            let epicsLogLevel: type_log_levels = type_log_levels.error;
            const epicsLogLevelEntryValue = selectedProfile.getEpicsLogLevel();
            if (epicsLogLevelEntryValue !== undefined) {
                epicsLogLevel = type_log_levels[epicsLogLevelEntryValue as keyof typeof type_log_levels];
            }
            const settings = selectedProfile.convertToTcaInput();
            const env = {
                ...settings["EPICS CA Settings"],
                ...settings["EPICS PVA Settings"],
                ...settings["epics-tca Settings"],
            };
            const ca = searchAddressList(env.EPICS_CA_ADDR_LIST);
            const pva = searchAddressList(env.EPICS_PVA_ADDR_LIST);
            if (ca) env.EPICS_CA_ADDR_LIST = ca.hosts;
            if (pva) env.EPICS_PVA_ADDR_LIST = pva.hosts;
            this._context = new Context(env, epicsLogLevel);
            const udp = this._context.getUdpTransport();
            if (ca) udp.setCaBroadcastAddresses(ca.withPorts(udp.getCaBroadcastAddresses()));
            if (pva) udp.setPvaBroadcastAddresses(pva.withPorts(udp.getPvaBroadcastAddresses()));
            await this._context.initialize();
        } else {
            Log.info("EPICS context already exists");
        }
    };

    /** Script clients may omit the protocol. Renderer commands specify it explicitly. */
    normalizeName(name: string) {
        const profile = this.getMainProcess().getProfiles().getSelectedProfile();
        return normalizeChannelName(name, profile?.getEntry("EPICS Custom Environment", "Default Protocol"));
    }

    /** Local scope comes from the sending window, never from text in a PV name. */
    createChannelAgent(name: string, windowId: string): DisplayChannelAgent | undefined {
        const key = this.normalizeName(name);
        if (!key) return undefined;
        const existing = this.getChannelAgent(key, windowId);
        if (existing) return existing;
        let agent: DisplayChannelAgent;
        switch (getChannelProtocol(key)) {
            case ChannelProtocol.CA:
                agent = new CaChannelAgent(this, key);
                break;
            case ChannelProtocol.PVA:
                agent = new PvaChannelAgent(this, key);
                break;
            case ChannelProtocol.LOC:
                agent = new LocalChannelAgent(this, key, windowId);
                break;
            case ChannelProtocol.GLB:
                agent = new GlobalChannelAgent(this, key);
                break;
        }
        this.agents.set(agent.getChannelName(), agent);
        return agent;
    }

    getChannelAgent(name: string, windowId: string) {
        const key = this.normalizeName(name);
        if (!key) return undefined;
        return this.agents.get(key.startsWith("loc://") ? LocalChannelAgent.scopedName(key, windowId) : key);
    }

    getChannelAgents = (): ReadonlyMap<string, DisplayChannelAgent> => this.agents;

    removeChannelAgent(agent: DisplayChannelAgent) {
        if (this.agents.get(agent.getChannelName()) === agent) {
            this.agents.delete(agent.getChannelName());
        }
    }

    getConnection(protocol: "ca" | "pva", name: string) {
        const key = `${protocol}://${name}`;
        let connection = this.connections.get(key);
        if (!connection) {
            connection = new EpicsConnection(this, protocol, name);
            this.connections.set(key, connection);
        }
        return connection;
    }

    removeConnection(connection: EpicsConnection) {
        const key = `${connection.protocol}://${connection.name}`;
        if (this.connections.get(key) === connection) {
            this.connections.delete(key);
        }
    }

    /**
     * @returns {address: array of channel names}
     */
    generateEpicsStats = (): Record<string, any> => {
        const context = this.getContext();
        let result: Record<string, any> = {};
        if (context === undefined) {
            return result;
        } else {
            const networkStats = context.getNetworkStats();
            result = structuredClone(networkStats)

            const tcpTransports = context.getTcpTransports();
            for (let [address, tcpTransport] of Object.entries(tcpTransports.getTcpTransports())) {
                const channelNames = Object.keys(tcpTransport.getChannels());
                if (result["tcp"][address] !== undefined) {
                    result["tcp"][address]["channels"] = channelNames;
                }
            }

            const unconnectedCaChannelNames = Object.keys(context.getUnresolvedCaChannelsByName());
            const unconnectedPvaChannelNames = Object.keys(context.getUnresolvedPvaChannelsByName());
            const unconnectedChannelNames = [...unconnectedCaChannelNames, ...unconnectedPvaChannelNames];
            result["tcp"]["unresolved_channel_names"] = {};
            result["tcp"]["unresolved_channel_names"]["channels"] = unconnectedChannelNames;
            return result;
        }
    }

    getContext = () => this._context;
    getMainProcess = () => this._mainProcess;
    getDbd = () => this._dbd;
}
