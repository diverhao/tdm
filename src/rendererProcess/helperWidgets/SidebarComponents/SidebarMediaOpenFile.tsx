import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import { Media } from "../../widgets/Media/Media";

/**
 * Represents the file name of a Media widget in the sidebar.
 */
export class SidebarMediaOpenFile extends SidebarComponent {
    // show another file name, assigned inside _Element
    setFileName: (newName: string) => void = () => { };

    _Element = () => {
        const [fileName, setFileName] = React.useState<string>(this.getText()["fileName"]);
        this.setFileName = setFileName;

        this._updateFromWidget = (newFileName: string) => {
            this.getText()["fileName"] = newFileName;
            setFileName(newFileName);

            commitSidebarEdit(this.getWidgetKey());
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
                            alignItems: "center",
                        }}
                    >
                        {this.getMainWidget() instanceof Media ? <b>File</b> : "File"}
                        <div
                            style={{
                                display: "inline-flex",
                                flexDirection: "row",
                                justifyContent: "center",
                                alignItems: "center",
                            }}
                        >
                            {/* select image from gallery */}
                            <div
                                onClick={() => {
                                    const mainWidget = this.getMainWidget();
                                    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient()
                                    const symbolGallery = displayWindowClient.getSymbolGallery();
                                    // a relative name starts at the folder of the display
                                    const fileName = this.getText()["fileName"];
                                    const currentImage = fileName ? displayWindowClient.getDisplayWindowFile().resolvePath(fileName) : "";

                                    symbolGallery.createElement(
                                        // callback function when we click Select button
                                        (_symbolName: string, symbolContent: string) => {
                                            this.updateWidget(undefined, symbolContent);
                                            this.setFileName(symbolContent);
                                        },
                                        mainWidget.getWidgetKey(),
                                        currentImage,
                                    )
                                }}
                                style={{
                                    display: "inline-flex",
                                    flexDirection: "row",
                                    justifyContent: "center",
                                    alignItems: "center",
                                }}
                            >
                                <img
                                    src={`${getBasePath()}/webpack/resources/webpages/gallery.svg`}
                                    style={{
                                        width: 20,
                                        height: 15,
                                        objectFit: "scale-down",
                                    }}
                                ></img>
                            </div>

                            <div
                                onClick={() => {
                                    // to get the file name
                                    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                                    const displayWindowId = displayWindowClient.getWindowId();
                                    displayWindowClient
                                        .getIpcManager()
                                        .sendFromRendererProcess("select-a-file", {
                                            options: {
                                                displayWindowId: displayWindowId,
                                                widgetKey: this.getMainWidget().getWidgetKey(),
                                                filterType: "media",
                                            }
                                        });
                                }}
                            >
                                <img
                                    src={`${getBasePath()}/webpack/resources/webpages/open-file-symbol.svg`}
                                    style={{
                                        width: 20,
                                        height: 15,
                                        objectFit: "scale-down",
                                    }}
                                ></img>
                            </div>
                        </div>
                    </div>
                </this._BlockTitle>
                <this._BlockBody>
                    <form onSubmit={(event: React.FormEvent<HTMLFormElement>) => this.updateWidget(event, fileName)} style={this.getFormStyle()}>
                        <this._ElementInputLabel
                            value={fileName}
                            setValue={setFileName}
                            readableText={"Media file name"}
                            updater={(newValue: string) => { this.updateWidget(undefined, newValue) }}
                        >
                            Name:
                        </this._ElementInputLabel>
                        <input
                            style={{
                                ...this.getInputStyle(),
                                width: "65.6%",
                            }}
                            type="string"
                            name="fileName"
                            value={fileName}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                                const newVal = event.target.value;
                                setFileName(newVal);
                            }}
                            // must use enter to change the value
                            onBlur={() => {
                                if (this.getText()["fileName"] !== fileName) {
                                    setFileName(this.getText()["fileName"]);
                                }
                            }}
                        />
                    </form>
                </this._BlockBody>
            </>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        const oldVal = this.getText()["fileName"];
        if (propertyValue === oldVal) {
            return;
        } else {
            this.getText()["fileName"] = propertyValue;
        }

        commitSidebarEdit(this.getWidgetKey());
    };
}
