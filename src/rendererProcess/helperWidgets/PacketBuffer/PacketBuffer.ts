/**
 * The newest packets seen by a network tool (CA Snooper, Casw), oldest first, and
 * which of them pass the filter of the tool.
 *
 * Each packet gets a running number when it is added. The number does not change when
 * older packets are dropped, so the list of shown packets always belongs to the packets.
 */
export class PacketBuffer<Packet extends { msSinceEpoch: number }> {

    private readonly _packets: Packet[] = [];
    // running number of the first packet in the buffer
    private _firstNumber: number = 0;
    // running numbers of the packets that pass the filter, ascending
    private _shownNumbers: number[] = [];
    private _filter: (packet: Packet) => boolean = () => true;
    // how far the clock of this computer is ahead of the one that gives the packets their time, a browser may run on
    // another computer
    private _clockOffset: number = 0;

    getPackets = (): Packet[] => {
        return this._packets;
    }

    getShownCount = (): number => {
        return this._shownNumbers.length;
    }

    /**
     * Position in the buffer of the shown packet number `line`, counted from 0
     */
    getShownIndex = (line: number): number => {
        return this._shownNumbers[line] - this._firstNumber;
    }

    getRunningNumber = (index: number): number => {
        return this._firstNumber + index;
    }

    /**
     * Add packets and drop the oldest ones above `maxCount`
     *
     * @returns the number of dropped packets
     */
    add = (packets: Packet[], maxCount: number): number => {
        for (const packet of packets) {
            if (this._filter(packet)) {
                this._shownNumbers.push(this._firstNumber + this._packets.length);
            }
            this._packets.push(packet);
        }
        const dropCount = Math.max(0, this._packets.length - maxCount);
        this.dropOldest(dropCount);
        return dropCount;
    }

    clear = () => {
        this.dropOldest(this._packets.length);
    }

    /** Learn the difference of the clocks from the newest packet of a message that has just arrived. */
    compareClocks = (packet: Packet) => {
        this._clockOffset = Date.now() - packet.msSinceEpoch;
    }

    private dropOldest = (count: number) => {
        this._packets.splice(0, count);
        this._firstNumber += count;
        const firstKept = this._shownNumbers.findIndex(number => number >= this._firstNumber);
        this._shownNumbers.splice(0, firstKept === -1 ? this._shownNumbers.length : firstKept);
    }

    setFilter = (filter: (packet: Packet) => boolean) => {
        this._filter = filter;
        this._shownNumbers = [];
        this._packets.forEach((packet, index) => {
            if (filter(packet)) {
                this._shownNumbers.push(this._firstNumber + index);
            }
        });
    }

    /**
     * The packets at these positions, without the ones that the filter hides
     */
    getShownPacketsAt = (indices: number[]): Packet[] => {
        return indices.map(index => this._packets[index]).filter(packet => packet !== undefined && this._filter(packet));
    }

    /**
     * The time, by the clock of the packets, at which the last seconds have begun
     */
    getStartTime = (seconds: number): number => {
        return Date.now() - this._clockOffset - seconds * 1000;
    }

    /**
     * The shown packets that arrived after this time, oldest first
     */
    getShownPacketsAfter = (msSinceEpoch: number): Packet[] => {
        let line = this._shownNumbers.length;
        while (line > 0 && this._packets[this.getShownIndex(line - 1)].msSinceEpoch > msSinceEpoch) {
            line--;
        }
        return this._shownNumbers.slice(line).map(number => this._packets[number - this._firstNumber]);
    }
}
