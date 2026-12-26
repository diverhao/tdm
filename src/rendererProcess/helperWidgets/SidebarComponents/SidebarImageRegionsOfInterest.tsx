import { SidebarComponent } from "./SidebarComponent";
import * as React from "react";
import { getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { ElementButton } from "../SharedElements/MacrosTable";
import { Image } from "../../widgets/Image/Image";
import { type_Image_roi } from "../../../common/types/type_widget_tdl";
import { Collapsible } from "../ColorPicker/Collapsible";
import { rgbaArrayToRgbaStr } from "../../../common/GlobalMethods";

export class SidebarImageRegionsOfInterest extends SidebarComponent {
    _forceUpdate: any;
    // React keys of the regions. A region keeps its key when a region before it is deleted, otherwise its
    // input boxes would show the PV names of the deleted one.
    private readonly _roiKeys = new WeakMap<type_Image_roi, number>();
    private _numRoiKeys: number = 0;

    _Element = () => {
        const [, forceUpdate] = React.useState({});
        const mainWidget = this.getMainWidget() as Image;

        this._forceUpdate = () => {
            forceUpdate({});
        };

        return (
            <>
                <this._BlockTitle>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "row",
                            justifyContent: "space-between",
                            width: "100%",
                            whiteSpace: "nowrap",
                        }}
                    >
                        <b>Regions of Interest</b>
                        <ElementButton
                            onClick={this.updateWidgetAddRoi}
                        >
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/add-symbol.svg`}
                                style={{
                                    width: "60%",
                                    height: "60%",
                                }}
                            ></img>
                        </ElementButton>
                    </div>
                </this._BlockTitle>
                <this._BlockBody>
                    <div
                        style={{
                            display: "inline-flex",
                            flexDirection: "column",
                            position: "relative",
                        }}
                    >
                        {mainWidget.getRegionsOfInterest().map(
                            (
                                roi: type_Image_roi,
                                index: number
                            ) => {
                                return <this._ElementRoi key={this.getRoiKey(roi)} index={index} roi={roi} />;
                            }
                        )}
                    </div>
                </this._BlockBody>
            </>
        );
    };

    _ElementRoi = ({ roi, index }: { roi: type_Image_roi, index: number }) => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    width: "100%",
                    whiteSpace: "nowrap",
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        width: "100%",
                    }}
                >
                    <b># {index + 1}</b>
                    <ElementButton
                        onClick={(event) => {
                            this.updateWidgetDeleteRoi(event, index);
                        }}
                    >
                        <img
                            src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                            style={{
                                width: "60%",
                                height: "60%",
                            }}
                        ></img>
                    </ElementButton>
                </div>

                <this._ElementRoiPv roi={roi} field={"xPv"} label={"X:"} />
                <this._ElementRoiPv roi={roi} field={"yPv"} label={"Y:"} />
                <this._ElementRoiPv roi={roi} field={"widthPv"} label={"Width:"} />
                <this._ElementRoiPv roi={roi} field={"heightPv"} label={"Height:"} />
                <Collapsible
                    rgbColorStr={roi.color}
                    updateFromSidebar={(_event: React.SyntheticEvent | null | undefined, _propertyName: string, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
                        const newVal = rgbaArrayToRgbaStr(propertyValue as number[]);
                        const oldVal = roi.color;
                        if (newVal === oldVal) {
                            return;
                        } else {
                            roi.color = newVal;
                        }

                        this._forceUpdate();
                        commitSidebarEdit(this.getWidgetKey(), false);
                    }}
                    title={"Color"}
                    eventName={"color"}
                />
            </div>
        )
    }

    private getRoiKey = (roi: type_Image_roi): number => {
        let key = this._roiKeys.get(roi);
        if (key === undefined) {
            key = this._numRoiKeys++;
            this._roiKeys.set(roi, key);
        }
        return key;
    }

    _ElementRoiPv = ({ roi, field, label }: { roi: type_Image_roi, field: "xPv" | "yPv" | "widthPv" | "heightPv", label: string }) => {
        const [pvName, setPvName] = React.useState<string>(roi[field]);
        return (
            <form
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    if (roi[field] !== pvName) {
                        roi[field] = pvName;
                        commitSidebarEdit(this.getWidgetKey());
                    }
                }}
                style={this.getFormStyle()}
            >
                <div>{label}</div>
                <input
                    style={{ ...this.getInputStyle(), width: "60%" }}
                    type="text"
                    value={pvName}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        setPvName(event.target.value);
                    }}
                    // must use enter to change the value
                    onBlur={() => {
                        setPvName(roi[field]);
                    }}
                />
            </form>
        );
    }

    updateWidgetAddRoi = () => {
        const mainWidget = this.getMainWidget() as Image;
        mainWidget.getRegionsOfInterest().push({
            xPv: "",
            yPv: "",
            widthPv: "",
            heightPv: "",
            color: "rgba(255, 0, 0, 1)", // default red
        });
        this._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    }

    updateWidgetDeleteRoi = (_event: React.SyntheticEvent | null | undefined, index: number) => {
        const mainWidget = this.getMainWidget() as Image;
        mainWidget.getRegionsOfInterest().splice(index, 1);
        this._forceUpdate();

        commitSidebarEdit(mainWidget.getWidgetKey());
    }

    // no need to update widget from this sidebar component
    updateWidget = () => { };
}
