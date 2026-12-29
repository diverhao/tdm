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
    // When the packets have arrived here, by getTime(). Their own time comes from the clock of the main process, which may
    // run on another computer, and which can be set.
    private readonly _arrivals = new WeakMap<Packet, number>();
    // arrival of the newest packet that was dropped because there were too many
    private _droppedTime: number = -Infinity;
    // for getTime()
    private _time: number = 0;
    private _lastDate: number = Date.now();
    private _lastNow: number = Math.round(performance.now());
    // for takeRate()
    private _newCount: number = 0;
    private _rateTime: number = performance.now();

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
        if (dropCount > 0) {
            this._droppedTime = this.getArrival(dropCount - 1);
        }
        this.dropOldest(dropCount);
        return dropCount;
    }

    clear = () => {
        this.dropOldest(this._packets.length);
        this._droppedTime = -Infinity;
    }

    /** These packets have just arrived. They are added a little later, together with others. */
    noteArrival = (packets: Packet[]) => {
        const time = this.getTime();
        packets.forEach(packet => this._arrivals.set(packet, time));
        this._newCount += packets.length;
    }

    /**
     * Packets per second since the last call. The timer that asks for it once per second is late in a hidden window.
     */
    takeRate = (): number => {
        const now = performance.now();
        const seconds = (now - this._rateTime) / 1000;
        if (seconds <= 0) {
            // Keep the packets for the next sample if the clock has not advanced.
            return 0;
        }
        // The timer is always a few ms early or late. This must not show 10 packets per second as 9.98.
        const wholeSeconds = Math.round(seconds);
        const isOnTime = wholeSeconds > 0 && Math.abs(seconds - wholeSeconds) < 0.05;
        const rate = this._newCount / (isOnTime ? wholeSeconds : seconds);
        this._newCount = 0;
        this._rateTime = now;
        return Math.round(rate * 1000) / 1000;
    }

    /**
     * Time in ms that never goes back when the clock of the computer is set, and that also counts while the computer sleeps
     */
    private getTime = (): number => {
        const date = Date.now(), now = Math.round(performance.now());
        this._time += Math.max(date - this._lastDate, now - this._lastNow);
        this._lastDate = date;
        this._lastNow = now;
        return this._time;
    }

    /** A packet that nobody has noted is an old one. */
    private getArrival = (index: number): number => this._arrivals.get(this._packets[index]) ?? 0;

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

    isShown = (index: number): boolean => {
        const packet = this._packets[index];
        return packet !== undefined && this._filter(packet);
    }

    /**
     * The packets at these positions, without the ones that the filter hides
     */
    getShownPacketsAt = (indices: number[]): Packet[] => {
        return indices.filter(this.isShown).map(index => this._packets[index]);
    }

    /**
     * The shown packets that arrived in the last seconds, oldest first
     */
    getShownPacketsOfLast = (seconds: number): Packet[] => {
        const startTime = this.getTime() - seconds * 1000;
        let line = this._shownNumbers.length;
        while (line > 0 && this.getArrival(this.getShownIndex(line - 1)) > startTime) {
            line--;
        }
        return this._shownNumbers.slice(line).map(number => this._packets[number - this._firstNumber]);
    }

    /**
     * For how many seconds back the buffer still has all packets. Infinity if none was dropped.
     */
    getCompleteSeconds = (): number => {
        return (this.getTime() - this._droppedTime) / 1000;
    }
}
