const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const units = { B: 1, K: 2 ** 10, M: 2 ** 20, G: 2 ** 30 };

/**
 * The memory of processes as the Activity Monitor of macOS shows it: also what the system has compressed or moved to the
 * disk. Without that, a program that grows can look as if it gets smaller.
 *
 * @param {number[]} pids
 * @returns {Promise<Map<number, number>>} bytes, empty on other systems
 */
async function measureProcesses(pids) {
    if (process.platform !== "darwin") return new Map();
    const { stdout } = await promisify(execFile)("/usr/bin/top", ["-l", "1", "-stats", "pid,mem"], { maxBuffer: 1 << 24 });
    const wanted = new Set(pids);
    return new Map(stdout.split("\n").flatMap(line => {
        const match = line.match(/^(\d+)\s+(\d+)([BKMG])/);
        return match && wanted.has(Number(match[1])) ? [[Number(match[1]), Number(match[2]) * units[match[3]]]] : [];
    }));
}

module.exports = { measureProcesses };
