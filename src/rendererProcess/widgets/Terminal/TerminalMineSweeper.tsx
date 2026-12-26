import * as React from "react";
import type { Terminal } from "./Terminal";

/** The minesweeper game that the command "bossisaway" shows on top of the Terminal. */
export class TerminalMineSweeper {
    private readonly terminal: Terminal;

    /** number of rows and columns */
    private mineGrids = 8;
    /** -1 is a mine, other numbers count the mines around the field */
    private mineData: number[][] = [];
    private mineRevealed: boolean[][] = [];
    private mineChecked: boolean[][] = [];
    private mineFlagged: boolean[][] = [];
    private mineStatus: "playing" | "exploded" | "not-started" = "not-started";
    private forceUpdateMineField: (value: object) => void = () => { };

    constructor(terminal: Terminal) {
        this.terminal = terminal;
        this.initMineData(this.mineGrids, this.mineGrids);
    }

    private initMineData = (dimensionX: number, dimensionY: number) => {
        const percentile = 20;
        const createGrid = <T,>(value: T) => Array.from({ length: dimensionX }, () => new Array<T>(dimensionY).fill(value));

        const data = createGrid(0);
        for (let ii = 0; ii < dimensionX; ii++) {
            for (let jj = 0; jj < dimensionY; jj++) {
                const hasMine = Math.random() * 100 < percentile;
                if (hasMine) {
                    data[ii][jj] = -1;
                    // the other neighbors count this mine
                    for (let kk = ii - 1; kk <= ii + 1; kk++) {
                        for (let ll = jj - 1; ll <= jj + 1; ll++) {
                            if (data[kk]?.[ll] !== undefined && data[kk][ll] !== -1) {
                                data[kk][ll]++;
                            }
                        }
                    }
                }
            }
        }
        this.mineData = data;
        this.mineRevealed = createGrid(false);
        this.mineChecked = createGrid(false);
        this.mineFlagged = createGrid(false);
    };

    private getMineSize = () => {
        const { width, height } = this.terminal.getAllStyle();
        if (typeof width !== "number" || typeof height !== "number") {
            return Math.min(window.innerWidth, window.innerHeight);
        }
        return Math.min(width, height);
    };

    _Element = () => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdateMineField = forceUpdate;
        const [success, setSuccess] = React.useState(false);
        const smileyFaceElementRef = React.useRef<HTMLDivElement>(null);
        const returnElementRef = React.useRef<HTMLDivElement>(null);
        React.useEffect(() => {
            if (this.checkMineField()) {
                setSuccess(true);
            }
        });

        return (
            <div
                style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: "100%",
                    height: "100%",
                    backgroundColor: "rgba(255,255,255,1)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                }}
            >
                <div
                    style={{
                        width: this.getMineSize() * 0.9,
                        height: this.getMineSize(),
                        backgroundColor: "rgba(255, 255, 255, 1)",
                        display: "inline-flex",
                        flexDirection: "column",
                    }}
                >
                    <div
                        style={{
                            width: "100%",
                            height: "10%",
                            display: "inline-flex",
                            overflow: "visible",
                            justifyContent: "space-between",
                            alignItems: "center",
                        }}
                    >
                        <div>
                            <form>
                                <select
                                    onChange={(event) => {
                                        const difficulty = event.target.value;
                                        if (difficulty === "easy") {
                                            this.mineGrids = 8;
                                            setSuccess(false);
                                            this.resetMine();
                                        } else if (difficulty === "medium") {
                                            this.mineGrids = 12;
                                            setSuccess(false);
                                            this.resetMine();
                                        } else if (difficulty === "hard") {
                                            this.mineGrids = 20;
                                            setSuccess(false);
                                            this.resetMine();
                                        } else {
                                            // do nothing
                                        }
                                    }}
                                    defaultValue={
                                        this.mineGrids === 8 ? "easy" : this.mineGrids === 12 ? "medium" : this.mineGrids === 20 ? "hard" : ""
                                    }
                                >
                                    <option value={"easy"}>Easy</option>
                                    <option value={"medium"}>Medium</option>
                                    <option value={"hard"}>Hard</option>
                                </select>
                            </form>
                        </div>
                        <div
                            ref={smileyFaceElementRef}
                            style={{
                                aspectRatio: "1/1",
                                height: "50%",
                                overflow: "visible",
                            }}
                        >
                            {(() => {
                                return (
                                    <div
                                        onClick={() => {
                                            this.resetMine();
                                            setSuccess(false);
                                        }}
                                        onMouseEnter={() => {
                                            if (smileyFaceElementRef.current !== null) {
                                                smileyFaceElementRef.current.style["outline"] = "solid 5px rgba(180,180,180,1)";
                                                smileyFaceElementRef.current.style["cursor"] = "pointer";
                                            }
                                        }}
                                        onMouseLeave={() => {
                                            if (smileyFaceElementRef.current !== null) {
                                                smileyFaceElementRef.current.style["outline"] = "none";
                                                smileyFaceElementRef.current.style["cursor"] = "default";
                                            }
                                        }}
                                    >
                                        <svg viewBox="0 0 100 100" overflow="visible">
                                            <circle cx="50" cy="50" r="50" fill="rgba(255,255,0,1)" stroke="rgba(0,0,0,1)" strokeWidth="10" />
                                            <ellipse cx="35" cy="30" rx="5" ry="9" fill="rgba(0,0,0,1)" stroke="rgba(0,0,0,1)" strokeWidth="10" />
                                            <ellipse cx="65" cy="30" rx="5" ry="9" fill="rgba(0,0,0,1)" stroke="rgba(0,0,0,1)" strokeWidth="10" />
                                            {(() => {
                                                if (success) {
                                                    // good
                                                    return <path d="M 20 60 A 35 35 0 0 0 80 60" stroke="black" strokeWidth="5" fill="none"></path>;
                                                } else if (this.mineStatus === "exploded") {
                                                    // bad
                                                    return <path d="M 20 80 A 35 35 0 0 1 80 80" stroke="black" strokeWidth="5" fill="none"></path>;
                                                } else {
                                                    // ugly
                                                    return <path d="M 20 70 L 80 70" stroke="black" strokeWidth="5" fill="none"></path>;
                                                }
                                            })()}
                                        </svg>
                                    </div>
                                );
                            })()}
                        </div>
                        <div
                            ref={returnElementRef}
                            onClick={() => {
                                this.terminal.setMineSweeperVisible(false);
                            }}
                            style={{
                                backgroundColor: "rgba(180,180,180,1)",
                                borderRadius: 3,
                                paddingLeft: 10,
                                paddingRight: 10,
                                paddingTop: 3,
                                paddingBottom: 3,
                                display: "inline-flex",
                                justifyContent: "center",
                                alignItems: "center",
                            }}
                            onMouseEnter={() => {
                                if (returnElementRef.current !== null) {
                                    returnElementRef.current.style["cursor"] = "pointer";
                                    returnElementRef.current.style["backgroundColor"] = "rgba(200, 200, 200, 1)";
                                }
                            }}
                            onMouseLeave={() => {
                                if (returnElementRef.current !== null) {
                                    returnElementRef.current.style["cursor"] = "default";
                                    returnElementRef.current.style["backgroundColor"] = "rgba(180, 180, 180, 1)";
                                }
                            }}
                        >
                            Return
                        </div>
                    </div>
                    <div
                        style={{
                            width: "100%",
                            height: "90%",
                            backgroundColor: "rgba(255, 255, 255, 1)",
                            display: "inline-flex",
                            flexDirection: "column",
                        }}
                    >
                        {this.mineData.map((xData: number[], ii: number) => {
                            return (
                                <div
                                    key={ii}
                                    style={{
                                        display: "inline-flex",
                                        flexDirection: "row",
                                        height: `${this.terminal.getStyle()["height"] / this.mineGrids}px`,
                                        width: "100%",
                                    }}
                                >
                                    {xData.map((_, jj: number) => {
                                        return <this._ElementField key={`${ii}-${jj}`} ii={ii} jj={jj}></this._ElementField>;
                                    })}
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    };

    private _ElementField = ({ ii, jj }: { ii: number, jj: number }) => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    width: (this.getMineSize() * 0.9) / this.mineGrids,
                    height: (this.getMineSize() * 0.9) / this.mineGrids,
                    backgroundColor: "rgba(255, 255, 255, 1)",
                    justifyContent: "center",
                    alignItems: "center",
                }}
            >
                <this._ElementField1 ii={ii} jj={jj}></this._ElementField1>
            </div>
        );
    };

    private _ElementField1 = ({ ii, jj }: { ii: number, jj: number }) => {
        const value = this.mineData[ii][jj];
        const revealed = this.mineRevealed[ii][jj];
        const flagged = this.mineFlagged[ii][jj];

        if (value === -1) {
            return (
                // mine
                <div
                    style={{
                        backgroundColor: "rgba(220, 220, 220, 1)",
                        color: this.mineStatus === "exploded" ? "rgba(1, 1, 1, 1)" : flagged ? "rgba(0,0,0,1)" : "rgba(180, 180, 180, 0)",
                        width: "100%",
                        height: "100%",
                        justifyContent: "center",
                        alignItems: "center",
                        display: "inline-flex",
                        outline: "solid 2px black",
                        fontSize: Math.floor((this.getMineSize() / this.mineGrids) * 0.6),
                        userSelect: "none",
                    }}
                    onClick={(event: React.MouseEvent) => {
                        event.preventDefault();
                        if (this.mineStatus === "exploded") {
                            return;
                        }
                        if (this.mineStatus === "not-started") {
                            // restart the game
                            this.resetMine();
                            return;
                        }
                        this.mineStatus = "exploded";
                        this.forceUpdateMineField({});
                    }}
                    onAuxClick={(event: React.MouseEvent) => {
                        event.preventDefault();
                        if (this.mineStatus === "exploded") {
                            return;
                        }

                        this.mineFlagged[ii][jj] = !flagged;
                        this.forceUpdateMineField({});
                    }}
                >
                    {(() => {
                        if (this.mineStatus === "exploded") {
                            return <div>&#128163;</div>;
                        } else {
                            if (flagged) {
                                return <div>&#128681;</div>;
                            } else {
                                return <div>&#128163;</div>;
                            }
                        }
                    })()}
                </div>
            );
        } else {
            return (
                // number
                // 0, 1, 2, ..., 8
                <div
                    style={{
                        backgroundColor: revealed ? "rgba(225, 225, 0, 1)" : "rgba(220,220,220,1)",
                        color:
                            this.mineStatus === "exploded"
                                ? "rgba(0,0,0,1)"
                                : revealed
                                    ? "rgba(0, 0, 0, 1)"
                                    : flagged
                                        ? "rgba(0, 0, 0, 1)"
                                        : "rgba(180, 180, 180, 0)",
                        width: "100%",
                        height: "100%",
                        justifyContent: "center",
                        alignItems: "center",
                        display: "inline-flex",
                        outline: "solid 2px black",
                        fontSize: Math.floor((this.getMineSize() / this.mineGrids) * 0.6),
                        userSelect: "none",
                    }}
                    onClick={() => {
                        if (this.mineStatus === "exploded") {
                            return;
                        }
                        this.checkMineBlock(ii, jj);
                        this.forceUpdateMineField({});
                        if (this.mineStatus === "not-started") {
                            this.mineStatus = "playing";
                        }
                    }}
                    onAuxClick={(event: React.MouseEvent) => {
                        if (this.mineStatus === "exploded") {
                            return;
                        }
                        event.preventDefault();
                        this.mineFlagged[ii][jj] = !flagged;

                        this.forceUpdateMineField({});
                    }}
                >
                    {(() => {
                        if (this.mineStatus === "exploded") {
                            if (value === 0) {
                                return "";
                            } else {
                                return value;
                            }
                        } else {
                            if (flagged) {
                                return <div>&#128681;</div>;
                            } else {
                                if (value === 0) {
                                    return "";
                                } else {
                                    return value;
                                }
                            }
                        }
                    })()}
                </div>
            );
        }
    };

    private resetMine = () => {
        this.initMineData(this.mineGrids, this.mineGrids);
        this.mineStatus = "not-started";
        this.forceUpdateMineField({});
    };

    private checkMineField = () => {
        let success = true;
        for (let ii = 0; ii < this.mineData.length; ii++) {
            for (let jj = 0; jj < this.mineData[ii].length; jj++) {
                const value = this.mineData[ii][jj];
                const revealed = this.mineRevealed[ii][jj];
                if (value !== -1 && !revealed) {
                    success = false;
                    break;
                }
            }
        }
        return success;
    };

    // if this block is hidden, and its value is 0, then
    // reveal itself, and reveal all its neighbors
    private checkMineBlock = (ii: number, jj: number) => {
        if (this.mineData[ii] !== undefined && this.mineData[ii][jj] !== undefined) {
            if (this.mineChecked[ii][jj] === true) {
                return;
            }
            this.mineChecked[ii][jj] = true;
            if (this.mineData[ii][jj] === 0) {
                for (let offsetX = -1; offsetX < 2; offsetX++) {
                    for (let offsetY = -1; offsetY < 2; offsetY++) {
                        const kk = ii + offsetX;
                        const ll = jj + offsetY;
                        this.revealMineBlock(kk, ll);
                        // if this block is not revealed and this block is 0
                        if (this.mineChecked[kk] !== undefined && this.mineChecked[kk][ll] !== undefined && this.mineChecked[kk][ll] === false) {
                            this.checkMineBlock(kk, ll);
                        }
                    }
                }
            } else if (this.mineData[ii][jj] === -1) {
                this.mineStatus = "exploded";
            } else if (this.mineData[ii][jj] >= 0 && this.mineData[ii][jj] <= 8) {
                this.revealMineBlock(ii, jj);
            }
        }
    };

    // passively reveal the mine block
    private revealMineBlock = (ii: number, jj: number) => {
        if (this.mineData[ii] !== undefined && this.mineData[ii][jj] !== undefined) {
            this.mineRevealed[ii][jj] = true;
        }
    };
}
