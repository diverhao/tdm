import * as React from "react";
import { Collapsible } from "../ColorPicker/Collapsible";
import { Canvas } from "./Canvas";
import { SidebarCanvasScript } from "../SidebarComponents/SidebarCanvasScript";
import { Log } from "../../../common/Log";
import { g_widgets1, sidebarBorderWidth, calcSidebarWidth } from "../../global/GlobalVariables";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { g_flushWidgets } from "../Root/Root";
import { ElementMacrosTable } from "../SharedElements/MacrosTable";
import { parseNumberField } from "../SharedElements/parseNumberField";
import { sidebarFormStyle, SidebarBlockBody, SidebarHorizontalLine, sidebarInputStyle, SidebarSectionTitle } from "../SharedElements/SidebarBlocks";
import { SidebarLargeInput } from "../../widgets/BaseWidget/SidebarLargeInput";

export class CanvasSidebar {
    private _widgetKey: string;
    private _mainWidget: Canvas;
    private _sidebarCanvasScript: SidebarCanvasScript;
    private _sidebarLargeInput: SidebarLargeInput;

    // assigned inside _Element
    updateFromWidget: (event: React.SyntheticEvent | undefined, propertyName: string, propertyValue: number | string | number[] | string[] | boolean) => void = () => { };

    constructor(canvas: Canvas) {
        this._mainWidget = canvas;
        this._widgetKey = this._mainWidget.getWidgetKey() + "_sidbar";
        this._sidebarCanvasScript = new SidebarCanvasScript(this);
        this._sidebarLargeInput = new SidebarLargeInput();
    }

    // ---------------------- elements ------------------------
    private _Element = () => {
        // when we move the widget out of vertical range, the sidebar width is not calculated correctly due to the asynchronous
        // calculation of window size,
        // check the window vertical scrollbar width one more time to have a correct sidebar width
        const [sidebarWidthUpdater, setSidebarWidthUpdater] = React.useState<number>(calcSidebarWidth());
        React.useEffect(() => {
            if (sidebarWidthUpdater !== calcSidebarWidth()) {
                setSidebarWidthUpdater(calcSidebarWidth());
                g_widgets1.updateSidebar(true);
            }
        })

        // for updating sidebar display
        // the size fields hold the text while it is typed
        const [width, setWidth] = React.useState<number | string>(this._mainWidget.getStyle().width);
        const [height, setHeight] = React.useState<number | string>(this._mainWidget.getStyle().height);
        const [windowName, setWindowName] = React.useState<string>(this._mainWidget.getWindowName());
        const [xGridSize, setXGridSize] = React.useState<number>(this._mainWidget.getXGridSize())
        const [yGridSize, setYGridSize] = React.useState<number>(this._mainWidget.getYGridSize())
        const [widgetEdgeSnapSize, setWidgetEdgeSnapSize] = React.useState<number>(this._mainWidget.getWidgetEdgeSnapSize())

        const [showGrid, setShowGrid] = React.useState<boolean>(this._mainWidget.getShowGrid())

        // defined in sidebar, invoked from main widget
        const _updateFromWidget = React.useCallback(
            (_event: React.SyntheticEvent | undefined, propertyName: string, propertyValue: number | string | number[] | string[] | boolean): void => {
                switch (propertyName) {
                    case "width":
                        setWidth(propertyValue as number);
                        break;
                    case "height":
                        setHeight(propertyValue as number);
                        break;
                    case "select-a-file":
                        this.getSidebarCanvasScript().getUpdateFromWidget()(propertyValue as string);
                        break;

                    default:
                        Log.error("Unknown property from sidebar: ", propertyName);
                }
            },
            []
        );
        this.updateFromWidget = _updateFromWidget;

        // update locally
        const updateValue = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
            const newVal = event.target.value;
            switch (event.target.name) {
                case "width":
                    setWidth(newVal);
                    break;
                case "height":
                    setHeight(newVal);
                    break;
                case "windowName":
                    setWindowName(newVal as string);
                    break;
                //illegal name
                default:
                    Log.error("Sidebar illegal name", event.target.name);
                    throw new Error();
            }
        }, []);

        return (
            <div style={{ ...this._style, width: calcSidebarWidth() }}
                onMouseDown={this.handleMouseDown}
            >
                <h3>Canvas</h3>
                <SidebarSectionTitle>Window</SidebarSectionTitle>

                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        marginTop: 2,
                        marginBottom: 2,
                    }}
                >
                    <form
                        onSubmit={(event: React.FormEvent<HTMLFormElement>) => this.getUpdateFromSidebar()(event, "windowName", windowName)}
                        style={sidebarFormStyle}
                    >
                        <this._ElementInputLabel
                            value={`${windowName}`}
                            setValue={setWindowName}
                            readableText={"Window Title"}
                            updater={(newValue: string) => this.getUpdateFromSidebar()(undefined, "windowName", newValue)}
                        >
                            Title:
                        </this._ElementInputLabel>
                        <input
                            style={sidebarInputStyle}
                            type="text"
                            name="windowName"
                            value={windowName}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => updateValue(event)}
                            onBlur={() => {
                                if (this._mainWidget.getWindowName() !== windowName) {
                                    setWindowName(this._mainWidget.getWindowName());
                                }
                            }}
                        />
                    </form>
                </div>


                <SidebarHorizontalLine />

                <SidebarSectionTitle>Position</SidebarSectionTitle>
                {/* width and height */}
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        marginTop: 2,
                        marginBottom: 2,
                    }}
                >
                    <form
                        onSubmit={(event: React.FormEvent<HTMLFormElement>) => this.getUpdateFromSidebar()(event, "width", Math.trunc(parseNumberField(`${width}`)))}
                        style={sidebarFormStyle}
                    >
                        <div>Width:</div>
                        <input
                            style={sidebarInputStyle}
                            type="number"
                            name="width"
                            value={width}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => updateValue(event)}
                            onBlur={() => setWidth(this._mainWidget.getStyle().width)}
                        />
                    </form>

                    <form
                        onSubmit={(event: React.FormEvent<HTMLFormElement>) => this.getUpdateFromSidebar()(event, "height", Math.trunc(parseNumberField(`${height}`)))}
                        style={sidebarFormStyle}
                    >
                        <div>Height:</div>
                        <input
                            style={sidebarInputStyle}
                            type="number"
                            name="height"
                            value={height}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => updateValue(event)}
                            onBlur={() => setHeight(this._mainWidget.getStyle().height)}
                        />
                    </form>
                </div>

                <SidebarHorizontalLine />
                <SidebarSectionTitle>Macros</SidebarSectionTitle>
                <ElementMacrosTable
                    headlineName1={"Name"}
                    headlineName2={"Value"}
                    macrosData={this._mainWidget.getMacros().getArr()}
                ></ElementMacrosTable>

                <SidebarHorizontalLine />

                <SidebarBlockBody>
                    {this.getSidebarCanvasScript().getElement()}
                </SidebarBlockBody>{" "}
                <SidebarHorizontalLine />

                <SidebarSectionTitle>Background</SidebarSectionTitle>
                {/* background color */}
                <Collapsible
                    rgbColorStr={this._mainWidget.getStyle().backgroundColor}
                    updateFromSidebar={this.getUpdateFromSidebar()}
                    title={"Color"}
                    eventName={"background-color"}
                />

                <SidebarHorizontalLine />
                <SidebarSectionTitle>Grids</SidebarSectionTitle>

                {this.renderDistanceField("X size:", "xGridSize", xGridSize, setXGridSize, this._mainWidget.getXGridSize, this._mainWidget.setXGridSize)}
                {this.renderDistanceField("Y size:", "yGridSize", yGridSize, setYGridSize, this._mainWidget.getYGridSize, this._mainWidget.setYGridSize)}
                {/* grid color */}
                <Collapsible
                    rgbColorStr={this._mainWidget.getGridColor()}
                    updateFromSidebar={(_event: React.SyntheticEvent | null | undefined, _propertyName: string, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
                        const newVal = GlobalMethods.rgbaArrayToRgbaStr(propertyValue as number[]);
                        const oldVal = this._mainWidget.getGridColor();
                        if (newVal === oldVal) {
                            return;
                        } else {
                            this._mainWidget.setGridColor(newVal);
                        }

                        // the history is handled inside Collapsible

                        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
                        g_widgets1.addToForceUpdateWidgets("GroupSelection2");

                        g_flushWidgets();
                    }}
                    title={"Color"}
                    eventName={"grid-color"}
                />
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: 2,
                        marginBottom: 2,
                        width: "100%",
                    }}
                >
                    <div>Show Grids:</div>
                    <form
                        style={{
                            display: "inline-flex",
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                        }}
                    >
                        <input
                            type="checkbox"
                            checked={showGrid}
                            onChange={() => {
                                this._mainWidget.setShowGrid(!showGrid);
                                this.registerAndFlush();
                                setShowGrid(!showGrid);
                            }}
                        />
                    </form>
                </div>

                <SidebarHorizontalLine />
                <SidebarSectionTitle>Snap to widget edge</SidebarSectionTitle>

                {this.renderDistanceField("Distance:", "widgetEdgeSnapSize", widgetEdgeSnapSize, setWidgetEdgeSnapSize, this._mainWidget.getWidgetEdgeSnapSize, this._mainWidget.setWidgetEdgeSnapSize)}
                {this.getSidebarWidgetsList().getElement()}

            </div >
        );
    };

    private registerAndFlush = () => {
        g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        g_flushWidgets();
    };

    /** A field for the grid size or the snap distance. Enter stores the value, leaving the field restores the stored one. */
    private renderDistanceField = (
        label: string,
        name: string,
        value: number,
        setValue: (newValue: number) => void,
        getStoredValue: () => number,
        store: (newValue: number) => void,
    ) => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    marginTop: 2,
                    marginBottom: 2,
                }}
            >
                <form
                    onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                        event.preventDefault();
                        store(value);
                        this.registerAndFlush();
                    }}
                    style={sidebarFormStyle}
                >
                    <div>{label}</div>
                    <input
                        style={sidebarInputStyle}
                        type="text"
                        name={name}
                        value={value}
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                            const newValue = parseInt(event.target.value);
                            if (!isNaN(newValue)) {
                                setValue(newValue);
                            } else {
                                Log.error(`${label} ${event.target.value} is not a number, cannot change it`);
                            }
                        }}
                        onBlur={() => setValue(getStoredValue())}
                    />
                </form>
            </div>
        );
    };

    getElement = (): React.JSX.Element => {
        return <this._Element key={this._widgetKey}></this._Element>;
    };

    _ElementInputLabel = ({ value, setValue, children, readableText, updater }: any) => {
        return (
            <div
                onClick={() => {
                    this.getSidebarLargeInput().createElement(value, setValue, readableText, updater);
                }}
            >
                {children}
            </div>
        )
    }

    // ----------------------- mouse events --------------------
    /**
     * Right click button on side bar: copy/paste/cut, same as BaseWidgetSidebar
     */
    handleMouseDown = (event: React.MouseEvent) => {

        const activeElement = document.activeElement;

        if (event.button === 2 && g_widgets1.isEditing() && activeElement instanceof HTMLInputElement) {
            const hasSelection = window.getSelection() === null ? false : window.getSelection()?.toString() !== "";
            g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess(
                "show-context-menu-sidebar",
                {
                    mode: g_widgets1.isEditing() ? "editing" : "operating",
                    displayWindowId: g_widgets1.getRoot().getDisplayWindowClient().getWindowId(),
                    widgetKeys: [],
                    options: { hasSelection: hasSelection },
                }
            )
        }
    }

    // ---------------------- getters -------------------------

    getWidgetKey = (): string => {
        return this._widgetKey;
    };

    getMainWidget = (): Canvas => {
        return this._mainWidget;
    };

    // defined in widget, invoked in sidebar
    getUpdateFromSidebar = (): ((
        event: React.SyntheticEvent | null | undefined,
        propertyName: string,
        propertyValue: number | string | number[] | string[] | [string, string][]
    ) => void) => {
        return this._mainWidget.updateFromSidebar;
    };

    getSidebarCanvasScript = () => {
        return this._sidebarCanvasScript;
    }

    getSidebarWidgetsList = () => {
        return g_widgets1.getWidgetsSidebar().getSidebarWidgetsList();
    }

    getSidebarLargeInput = () => {
        return this._sidebarLargeInput;
    }

    // ---------------------- style ---------------------------

    private _style: Record<string, any> = {
        // inline-flex
        display: "inline-flex",
        justifyContent: "flex-start",
        alignItems: "flex-start",
        flexDirection: "column",
        // not "absolute"
        position: "fixed",
        // it is not a good practice to manaully assign a z-index to an element
        // but seems there is no other choices
        zIndex: 0,
        // box model
        top: 0,
        right: 0,
        margin: 0,
        padding: sidebarBorderWidth,
        borderWidth: 0,
        width: 100, // replace by calcSidebarWidth()
        height: "100%",
        overflowX: "hidden",
        overflowY: "scroll",
        userSelect: "none",
        // background color
        backgroundColor: "rgba(255,255,255,1)",
        // separator
        borderStyle: "solid",
        borderLeftWidth: sidebarBorderWidth,
        borderColor: "red",
        boxSizing: "border-box",
    };
}
