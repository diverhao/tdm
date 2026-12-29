import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { moveEntry } from "./moveEntry";
import { SidebarComponent } from "./SidebarComponent";
import { SidebarItemButtons } from "./SidebarItemButtons";
import { Polyline } from "../../widgets/Polyline/Polyline";
import { roundCoordinate } from "../../widgets/Polyline/roundCoordinate";
import { ElementButton, ElementMacroTd, ElementMacroTr } from "../SharedElements/MacrosTable";

/**
 * Represents the table of the points of a Polyline in the sidebar.
 */
export class SidebarPolylinePointsTable extends SidebarComponent {
    _forceUpdate: any;

    _Element = () => {
        const mainWidget = this.getMainWidget() as Polyline;
        const [, forceUpdate] = React.useState({});
        this._forceUpdate = () => {
            forceUpdate({});
        };
        return (
            <>
                <this._BlockTitle>
                    <div style={{ display: "inline-flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
                        <div>
                            <b>Points</b>
                        </div>
                    </div>
                </this._BlockTitle>
                <this._BlockBody>
                    <div
                        style={{
                            display: "inline-block",
                        }}
                    >
                        <table
                            style={{
                                margin: 0,
                                padding: 0,
                                borderSpacing: 0,
                            }}
                        >
                            <tbody>
                                <ElementMacroTr index={0}>
                                    <ElementMacroTd>
                                        <b>X</b>
                                    </ElementMacroTd>
                                    <ElementMacroTd
                                        style={{
                                            borderLeft: "1px solid #dddddd",
                                            paddingLeft: 3,
                                        }}
                                    >
                                        <b>Y</b>
                                    </ElementMacroTd>
                                    <ElementMacroTd>
                                        <div style={{
                                            width: "100%",
                                            display: "inline-flex",
                                            alignItems: "flex-end",
                                            justifyContent: "flex-end",
                                        }} >
                                            <ElementButton
                                                onClick={(event) => {
                                                    event?.preventDefault();
                                                    const { left, top, width, height } = mainWidget.getStyle();
                                                    const lastX = mainWidget.getPointsRelativeX().at(-1);
                                                    const lastY = mainWidget.getPointsRelativeY().at(-1);
                                                    // the first point of an empty line is in its corner
                                                    const newX = lastX === undefined ? left : 10 + lastX * width + left;
                                                    const newY = lastY === undefined ? top : 10 + lastY * height + top;
                                                    mainWidget.updateWidgetAddPoint(newX, newY, true);
                                                }}
                                            >
                                                <img
                                                    src={`${getBasePath()}/webpack/resources/webpages/add-symbol.svg`}
                                                    style={{
                                                        width: "50%",
                                                        height: "50%",
                                                    }}
                                                ></img>
                                            </ElementButton>
                                        </div>
                                    </ElementMacroTd>
                                </ElementMacroTr>
                                {mainWidget.getPointsRelativeX().map((pointRelativeX: number, index: number) => {
                                    const pointRelativeY = mainWidget.getPointsRelativeY()[index];
                                    return (
                                        <ElementMacroTr key={`${this.getWidgetKey()}-macros-${index}`} index={index + 1}>
                                            <ElementMacroTd>
                                                <this._ElementCoordinate
                                                    key={`x-${index}-${pointRelativeX}-${pointRelativeY}`}
                                                    dataArray={mainWidget.getPointsRelativeX()}
                                                    index={index}
                                                    direction={"x"}
                                                ></this._ElementCoordinate>
                                            </ElementMacroTd>
                                            <ElementMacroTd>
                                                <this._ElementCoordinate
                                                    key={`y-${index}-${pointRelativeX}-${pointRelativeY}`}
                                                    dataArray={mainWidget.getPointsRelativeY()}
                                                    index={index}
                                                    direction={"y"}
                                                ></this._ElementCoordinate>
                                            </ElementMacroTd>
                                            <ElementMacroTd>
                                                <div
                                                    style={{
                                                        display: "inline-flex",
                                                        flexDirection: "row",
                                                    }}
                                                >
                                                    <SidebarItemButtons
                                                        onMoveUp={(event) => this.updateWidgetMoveUpPoint(event, index)}
                                                        onMoveDown={(event) => this.updateWidgetMoveDownPoint(event, index)}
                                                        onRemove={() => {
                                                            if (mainWidget.getPointsRelativeX().length > 2) {
                                                                mainWidget.updateWidgetRemovePoint(index, true);
                                                            }
                                                        }}
                                                    />
                                                </div>
                                            </ElementMacroTd>
                                        </ElementMacroTr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </this._BlockBody>
            </>
        );
    };

    _ElementCoordinate = ({ dataArray, index, direction }: any) => {
        const sizeStr = direction === "x" ? "width" : "height";
        const size = this.getMainWidget().getStyle()[sizeStr];
        const elementRef = React.useRef<HTMLInputElement>(null);
        const coordinate = roundCoordinate(dataArray[index] * size);

        React.useEffect(() => {
            setVal(`${coordinate}`);
        }, [size]);

        const [val, setVal] = React.useState(`${coordinate}`);
        return (
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    // always, otherwise the browser submits the form and reloads the window
                    event.preventDefault();
                    const valNum = parseFloat(val);
                    if (!Number.isFinite(valNum)) {
                        setVal(`${coordinate}`);
                    } else if (valNum !== coordinate) {
                        this.updateWidgetCoordinate(event, valNum, dataArray, index, direction);
                    }
                }}
                style={this._macroFormStyle}
            >
                <input
                    ref={elementRef}
                    style={{
                        width: "100%",
                        padding: 0,
                        margin: 0,
                        border: 0,
                        outline: "none",
                        backgroundColor: "rgba(0, 0, 0, 0)",
                        cursor: "text",
                    }}
                    step="any"
                    type="text"
                    value={val}
                    placeholder={"value"}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        event.preventDefault();
                        setVal(event.target.value);
                    }}
                    onBlur={(event) => {
                        event.preventDefault();
                        if (elementRef.current !== null) {
                            elementRef.current.style["outline"] = "none";
                        }

                        if (`${coordinate}` !== val) {
                            setVal(`${coordinate}`);
                        }
                        const mainWidget = this.getSidebar().getMainWidget();
                        if (mainWidget instanceof Polyline) {
                            mainWidget.selectedPointIndex = -1;
                        }
                        commitSidebarEdit(this.getWidgetKey(), false);
                    }}
                    onFocus={(event) => {
                        event.preventDefault();
                        if (elementRef.current !== null) {
                            elementRef.current.style["outline"] = "solid 1px black";
                        }

                        const mainWidget = this.getSidebar().getMainWidget();
                        if (mainWidget instanceof Polyline) {
                            mainWidget.selectedPointIndex = index;
                        }
                        commitSidebarEdit(this.getWidgetKey(), false);
                    }}
                />
            </form>
        );
    };

    // change 3 things for each direction, e.g. for "x": this.getStyle()["left"], this.getStyle()["width"] and getPointsRelativeX()
    updateWidgetCoordinate = (event: React.SyntheticEvent | null | undefined, newValue: number, dataArray: number[], index: number, direction: "x" | "y") => {
        if (event) {
            event.preventDefault();
        }

        const sizeStr = direction === "x" ? "width" : "height";
        const positionStr = direction === "x" ? "left" : "top";
        const oldStyle = { ...this.getStyle() };
        const size = oldStyle[sizeStr];

        const dataArray2 = dataArray.map((value, ii) => ii === index ? newValue : value * size);

        const min = Math.min(...dataArray2);
        const max = Math.max(...dataArray2);
        const newPosition = this.getStyle()[positionStr] + min;
        // the points are still relative to the old position, minimum size is 5 px
        const newSize = Math.max(max - min, 5);
        this.getStyle()[positionStr] = newPosition;
        this.getStyle()[sizeStr] = newSize;

        for (let ii = 0; ii < dataArray.length; ii++) {
            dataArray[ii] = (dataArray2[ii] - min) / newSize;
        }
        (this.getMainWidget() as Polyline).keepPointsOnScreen(oldStyle);

        this.finishEdit();
    };

    updateWidgetMoveUpPoint = (event: React.SyntheticEvent | null | undefined, index: number) => {
        event?.preventDefault();
        if (index > 0) {
            this.movePoint(index, index - 1);
        }
    };

    updateWidgetMoveDownPoint = (event: React.SyntheticEvent | null | undefined, index: number) => {
        event?.preventDefault();
        if (index < (this.getMainWidget() as Polyline).getPointsRelativeX().length - 1) {
            this.movePoint(index, index + 1);
        }
    };

    /** Change places with the point above or below. */
    private movePoint = (index: number, newIndex: number) => {
        const mainWidget = this.getMainWidget() as Polyline;
        moveEntry(mainWidget.getPointsRelativeX(), index, newIndex);
        moveEntry(mainWidget.getPointsRelativeY(), index, newIndex);

        this._forceUpdate();
        this.finishEdit();
    };

    private finishEdit = () => {
        g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        g_widgets1.updateSidebar(true);
        commitSidebarEdit(this.getWidgetKey(), false);
    };

    // no need to update widget from this sidebar component
    updateWidget = () => { };

    private _macroFormStyle: Record<string, any> = {
        display: "inline-flex",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: 2,
        marginBottom: 2,
        width: "95%",
    };
}
