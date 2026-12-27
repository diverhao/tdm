// A real IOC (softIocPVX) on loopback. It can be killed, started again, and frozen as if its network was unplugged.
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { createDatabase } = require("./records.cjs");

const host = "127.0.0.1";

class Ioc {
    /** Its process has ended, or was never started. */
    hasEnded = true;
    /** How often it was started before */
    generation = -1;
    output = "";
    _commands = 0;
    _lastCommand = Promise.resolve();

    /**
     * @param name one letter, all records start with LR:<name>:
     * @param ports ca, pva and search are its own ones. repeater and beacon belong to the client, who hears from the IOC there.
     */
    constructor(name, { program, folder, ports }) {
        this.name = name;
        this.prefix = `LR:${name}:`;
        this.program = program;
        this.folder = folder;
        this.env = {
            HOME: folder, EPICS_CA_AUTO_ADDR_LIST: "NO", EPICS_CA_ADDR_LIST: `${host}:${ports.ca}`, EPICS_PVA_AUTO_ADDR_LIST: "NO", EPICS_PVA_ADDR_LIST: `${host}:${ports.search}`,
            EPICS_CA_SERVER_PORT: String(ports.ca), EPICS_CA_REPEATER_PORT: String(ports.repeater),
            EPICS_CAS_INTF_ADDR_LIST: host, EPICS_CAS_SERVER_PORT: String(ports.ca),
            EPICS_CAS_AUTO_BEACON_ADDR_LIST: "NO", EPICS_CAS_BEACON_ADDR_LIST: host, EPICS_CAS_BEACON_PORT: String(ports.repeater),
            EPICS_PVAS_INTF_ADDR_LIST: host, EPICS_PVAS_SERVER_PORT: String(ports.pva), EPICS_PVAS_BROADCAST_PORT: String(ports.search),
            EPICS_PVAS_AUTO_BEACON_ADDR_LIST: "NO", EPICS_PVAS_BEACON_ADDR_LIST: `${host}:${ports.beacon}`,
        };
    }

    async start() {
        this.generation++;
        const file = join(this.folder, `ioc-${this.name}.db`);
        writeFileSync(file, createDatabase(this.prefix, this.generation));
        this.output = "";
        const ioc = this.process = spawn(this.program, ["-d", file], { cwd: this.folder, env: this.env, stdio: ["pipe", "pipe", "pipe"] });
        for (const stream of [ioc.stdout, ioc.stderr]) stream.setEncoding("utf8").on("data", text => { this.output = (this.output + text).slice(-200000); });
        ioc.stdin.on("error", () => {});
        this._ended = new Promise(resolve => ioc.once("exit", (code, signal) => {
            this.hasEnded = true;
            this.ending = { code, signal };
            resolve();
        }));
        await once(ioc, "spawn");
        this.hasEnded = false;
        await this.command("");
    }

    /** Pull the plug. An IOC that has ended by itself is no problem here, see hasEnded. */
    async kill() {
        this.process.kill("SIGKILL");
        await Promise.race([this._ended, delay(10000, undefined, { ref: false })]);
        if (!this.hasEnded) throw new Error(`IOC ${this.name} does not end`);
    }

    /** It keeps its connections but does not answer any more. */
    freeze() {
        this.process.kill("SIGSTOP");
    }

    /** The IOC is there again, whatever has happened to it. */
    async restore() {
        if (this.hasEnded) await this.start();
        else this.process.kill("SIGCONT");
    }

    /** @returns {Promise<string>} what the shell of the IOC prints for a command. One command waits for the other. */
    command(text) {
        const result = this._lastCommand.then(() => this._run(text));
        this._lastCommand = result.catch(() => {});
        return result;
    }

    async _run(text) {
        const end = `end-of-command-${++this._commands}`;
        this.process.stdin.write(`${text}\necho ${end}\n`);
        for (const start = Date.now(); Date.now() - start < 20000 && !this.hasEnded; await delay(5)) {
            const index = this.output.indexOf(end + "\n");
            if (index !== -1) {
                const result = this.output.slice(0, index);
                this.output = this.output.slice(index + end.length + 1);
                // the prompts have a color
                return result.replace(/\x1b\[[\d;]*m/g, "").replaceAll("epics> ", "");
            }
        }
        throw new Error(`IOC ${this.name} does not answer to "${text}": ${this.output.slice(-1000)}`);
    }

    /** @returns {Promise<string>} the value of a field, e.g. of "N1" or "N1.EGU" */
    async read(field) {
        const output = await this.command(`dbgf ${this.prefix}${field}`);
        const match = output.match(/^DB[RF]_\w+(?:\[\d+\])?:\s+(.*?)\s*$/m);
        if (match === null) throw new Error(`${field} of IOC ${this.name}: ${output}`);
        // an integer comes with its hexadecimal number
        return match[1].replace(/^"(.*)"$/, "$1").replace(/ = 0x[\da-f]+$/i, "");
    }

    async write(field, value) {
        await this.command(`dbpf ${this.prefix}${field} "${value}"`);
    }
}

module.exports = { Ioc, host };
