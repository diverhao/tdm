import * as React from "react";
import { GroupSelection2 } from "./GroupSelection2";
import { defaultFontSize, defaultFontFamily } from "../../../common/GlobalVariables";
import { g_widgets1, sidebarBorderWidth, calcSidebarWidth } from "../../global/GlobalVariables";
import { Log } from "../../../common/Log";
import { g_flushWidgets } from "../Root/Root";
import { parseNumberField } from "../SharedElements/parseNumberField";
import { sidebarFormStyle, SidebarBlockBody, SidebarHorizontalLine, SidebarSectionTitle } from "../SharedElements/SidebarBlocks";

export class GroupSelectionSidebar2 {
    private _widgetKey: string;
    private _mainWidget: GroupSelection2;
    // assigned inside _Element
    updateFromWidget: (event: React.SyntheticEvent | undefined, propertyName: string, propertyValue: number | string | number[] | string[] | boolean) => void = () => { };

    constructor(groupSelection2: GroupSelection2) {
        this._mainWidget = groupSelection2;
        this._widgetKey = this._mainWidget.getWidgetKey() + "-sidebar";
    }

    // ------------------------------------- elements --------------------------------------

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

        // this element is always rendered after the GroupSelection2.calcSize(), the _leftShown is always up-to-date
        // the fields hold the text while it is typed
        const [left, setLeft] = React.useState<number | string>(this._mainWidget._leftShown);
        const [top, setTop] = React.useState<number | string>(this._mainWidget._topShown);
        const [width, setWidth] = React.useState<number | string>(this._mainWidget._widthShown);
        const [height, setHeight] = React.useState<number | string>(this._mainWidget._heightShown);

        const updateFromWidget = React.useCallback(
            (_event: React.SyntheticEvent | undefined, propertyName: string, propertyValue: number | string | number[] | string[] | boolean) => {
                switch (propertyName) {
                    case "left":
                        setLeft(propertyValue as number);
                        break;
                    case "top":
                        setTop(propertyValue as number);
                        break;
                    case "width":
                        setWidth(propertyValue as number);
                        break;
                    case "height":
                        setHeight(propertyValue as number);
                        break;
                    default:
                        Log.error("Unknown property from sidebar: ", propertyName);
                        return;
                }
            },
            []
        );

        this.updateFromWidget = updateFromWidget;

        return (
            <div style={{ ...this._sidebarStyle, width: calcSidebarWidth() }}>
                <h3>{this._mainWidget.getWidgets().size} Widgets Selected</h3>
                {/* ---------------- positions -------------------------- */}
                <SidebarSectionTitle>Position</SidebarSectionTitle>
                <SidebarBlockBody>
                    {this.renderNumberField("X:", "left", left, setLeft, () => this._mainWidget._leftShown)}
                    {this.renderNumberField("Y:", "top", top, setTop, () => this._mainWidget._topShown)}
                    {this.renderNumberField("Width:", "width", width, setWidth, () => this._mainWidget._widthShown)}
                    {this.renderNumberField("Height:", "height", height, setHeight, () => this._mainWidget._heightShown)}
                    <SidebarHorizontalLine />
                    <SidebarSectionTitle>Font size</SidebarSectionTitle>
                    <SidebarBlockBody>
                        <this._ElementChangeFontSize dSize={1}></this._ElementChangeFontSize>
                        <this._ElementChangeFontSize dSize={-1}></this._ElementChangeFontSize>
                    </SidebarBlockBody>
                </SidebarBlockBody>
            </div>
        );
    };

    /** A field for the position or the size. Enter applies the number, leaving the field shows the present one again. */
    private renderNumberField = (
        label: string,
        name: string,
        value: number | string,
        setValue: (newValue: number | string) => void,
        getPresentValue: () => number,
    ) => {
        return (
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => this.getUpdateFromSidebar()(event, name, Math.trunc(parseNumberField(`${value}`)))}
                style={sidebarFormStyle}
            >
                <div>{label}</div>
                <input
                    style={this._defaultInputStyle}
                    type="number"
                    name={name}
                    value={value}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setValue(event.target.value)}
                    // must use enter to change the value
                    onBlur={() => setValue(getPresentValue())}
                />
            </form>
        );
    };

    getElement = () => {
        return <this._Element key={this._widgetKey} />;
    };

    changeFontSize = (dSize: number) => {
        if (!g_widgets1.isEditing()) {
            return;
        }
        let changed = false;
        for (const [widgetKey, widget] of this._mainWidget.getWidgets()) {
            const style = widget.getStyle();
            // either a number or a text with px. A shape may not have a font.
            const fontSize = parseFloat(`${style["fontSize"]}`);
            // a text of less than one pixel cannot be seen, and a negative size is not valid
            const newFontSize = Math.max(1, fontSize + dSize);
            if (!Number.isFinite(fontSize) || newFontSize === fontSize) {
                continue;
            }
            style["fontSize"] = newFontSize;
            changed = true;
            g_widgets1.addToForceUpdateWidgets(widgetKey);
        }
        if (changed) {
            g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        }
        g_widgets1.addToForceUpdateWidgets("GroupSelection2");
        g_flushWidgets();
    }

    private _ElementChangeFontSize = ({ dSize }: any) => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        return <div
            ref={elementRef}
            style={{
                width: "70%",
                marginTop: 2,
                marginBottom: 2,
                backgroundColor: "rgba(230, 230, 230, 1)",
                cursor: "pointer",
                borderRadius: 2,
                padding: 4,
                paddingLeft: 5,
                border: "solid 1px rgba(100, 100, 100, 1)"
            }}

            onMouseEnter={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["backgroundColor"] = "rgba(200, 200, 200, 1)";
                }
            }}
            onMouseLeave={() => {
                if (elementRef.current !== null) {
                    elementRef.current.style["backgroundColor"] = "rgba(220, 220, 220, 1)";
                }
            }}
            onClick={() => {
                this.changeFontSize(dSize);
            }}
        >
            {dSize > 0 ? "Increase" : "Decrease"} {Math.abs(dSize)} px
        </div>
    }

    // ----------------------------------- styles ----------------------------

    private _sidebarStyle: Record<string, any> = {
        // inline-flex
        display: "inline-flex",
        justifyContent: "flex-start",
        alignItems: "flex-start",
        flexDirection: "column",
        // not "absolute"
        position: "fixed",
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
        // background
        backgroundColor: "rgba(255,255,255,1)",
        // separator
        borderStyle: "solid",
        borderLeftWidth: sidebarBorderWidth,
        borderColor: "red",
        boxSizing: "border-box",
    };

    private _defaultInputStyle: Record<string, any> = {
        width: "50%",
        fontFamily: defaultFontFamily,
        fontSize: defaultFontSize,
    };

    // -------------------------------- getters ------------------------------

    getUpdateFromSidebar = (): ((event: React.SyntheticEvent | undefined, propertyName: string, propertyValue: number | string | number[] | string[] | boolean) => void) => {
        return this._mainWidget.updateFromSidebar;
    };
}
