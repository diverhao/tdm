import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { getCurrentTdlFolder } from "../BaseWidget/currentTdlFolder";
import { calcSymbolIndex, isPhoebusWidget } from "../BaseWidget/phoebusState";
import { SymbolRule } from "./SymbolRule";
import { SymbolSidebar } from "./SymbolSidebar";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { isAbsoluteFilePath, joinFilePath, toFileAddress } from "../../../common/filePath";
import { type_Symbol_tdl, defaultSymbolTdl } from "../../../common/types/type_widget_tdl";

/** The size of the pictures from the server that a widget keeps [characters]. A rule can name a new one for each value of a PV. */
const maxServerPicturesSize = 50 * 1024 * 1024;

/** A file that could not be read is asked for again after this time [ms], when its state comes back. */
const readAgainTime = 60 * 1000;

export class Symbol extends BaseWidget {
    _rules: BaseWidgetRules;
    _itemNames: string[];
    _itemValues: number[];
    // web mode: the pictures read from the server by their full file names, and when they came [ms]. The content is ""
    // for a file that cannot be read.
    private readonly _serverPictures = new Map<string, { content: string, time: number }>();
    // web mode: the pictures that are on their way
    private readonly _requestedPictures = new Set<string>();
    // the full file name of the picture that belongs to the present state
    private _shownPicture: string = "";

    constructor(widgetTdl: type_Symbol_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");

        // copies, because the sidebar changes the lists in place
        this._itemNames = [...widgetTdl.itemNames];
        this._itemValues = [...widgetTdl.itemValues];
        // ensure the same number of states
        const numStates = Math.min(this._itemNames.length, this._itemValues.length);
        this._itemNames.splice(numStates);
        this._itemValues.splice(numStates);

        this._rules = new BaseWidgetRules(this, widgetTdl, SymbolRule);
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={this.getElementBodyRawStyle()}>
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
        const allText = this.getAllText();
        const justifyContent = allText.horizontalAlign;
        const alignItems = allText.verticalAlign;
        const outline = this._getElementAreaRawOutlineStyle();
        const backgroundColor = this._getElementAreaRawBackgroundStyle();

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    position: "absolute",
                    overflow: "visible",
                    userSelect: "none",
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    outline: outline,
                    backgroundColor: backgroundColor,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementSymbol></this._ElementSymbol>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementSymbol = () => {
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const objectFit = allText["stretchToFit"] ? "fill" : "contain";
        const width = allStyle["width"];
        const height = allStyle["height"];

        // find the corresponding image for current PV value
        let { index, value, fileName } = this.calcFileName();
        const fallbackFileNameRaw = allText["fileName"]; // unresolved fallback file name
        const isPhoebus = isPhoebusWidget(this);
        // Phoebus has the fallback image only for the numbers above the last state, and no image for those below 0
        const hasNoImage = isPhoebus && index < 0 && value !== undefined && value < 0;
        if (index < 0) {
            // cannot find the corresponding index
            // show the fallback image
            fileName = hasNoImage ? "" : this.resolveFileName(fallbackFileNameRaw);
        }

        const truncateString = (str: string, length: number = 3) => {
            if (str && str.length > length) {
                return str.substring(0, length) + '...';
            }
            return str;
        };

        const [imageError, setImageError] = React.useState(false);
        React.useEffect(() => {
            setImageError(false);
            this._shownPicture = fileName;
            this.fetchServerPicture(fileName);
        }, [fileName])

        const isServerFile = this.isServerFile(fileName);
        if (isServerFile && !this._serverPictures.has(fileName)) {
            // it comes in a moment
            return null;
        }
        const pictureSource = this.getPictureSource(fileName);

        if (isPhoebus && index >= 0 && fileName === "") {
            // a state without a file name shows nothing
            return null;
        }

        if (imageError || hasNoImage || (isServerFile && pictureSource === "")) {
            // if cannot find the image (regular image or fallback image), show a simple SVG
            return (
                <svg
                    width={width}
                    height={height}
                    viewBox="0 0 200 200"
                    xmlns="http://www.w3.org/2000/svg"
                    style={{ objectFit: objectFit }}
                >
                    <rect width="200" height="200" fill="#f5f5f5" />
                    <circle cx="100" cy="100" r="80" fill="none" stroke="#ddd" strokeWidth="2" />
                    <text
                        x="100"
                        y="100"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize="36"
                        fill="#999"
                    >
                        {value === undefined ? "" : truncateString(`${value}`)}
                    </text>
                </svg>
            );
        } else {
            return (
                <img
                    src={pictureSource}
                    style={{
                        width: "100%",
                        height: "100%",
                        objectFit: objectFit,
                        opacity: allText["opacity"],
                    }}
                    onError={() => {
                        // cannot find the corresponding image
                        setImageError(true);
                    }}
                    alt="..."
                ></img>
            )
        }
    }

    // -------------------- helper functions ----------------

    /**
     * resolve a file name, do not check if the file exists, this is handled in
     * on-error event
     * 
     * if the file name is a URI type image (e.g., data:image/...), or an address on a web server, return directly.
     * if the file name is relative, it is expanded with respect to the tdl file location.
     */
    resolveFileName = (rawFileName: string): string => {
        // it can have macros
        const fileName = rawFileName.includes("$") ? this.getAllMacros().apply(rawFileName) : rawFileName;
        if (GlobalMethods.isDataUri(fileName) || GlobalMethods.isRemotePath(fileName)) {
            return fileName;
        }

        // if a relative path, use TDL file folder as base path
        if (!isAbsoluteFilePath(fileName)) {
            return joinFilePath(getCurrentTdlFolder(this), fileName);
        } else {
            return fileName;
        }
    }

    /** Whether the picture is a file on the server, which the web browser cannot read by its name. */
    private isServerFile = (fileName: string): boolean => {
        return fileName !== "" && !GlobalMethods.isDataUri(fileName) && !GlobalMethods.isRemotePath(fileName)
            && g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode() === "web";
    }

    /** Address of a picture for the browser, "" if the server has not sent it. */
    getPictureSource = (fileName: string): string => {
        return this.isServerFile(fileName) ? this._serverPictures.get(fileName)?.content ?? "" : toFileAddress(fileName);
    }

    /** Web mode: ask for a picture when it is needed for the first time, the reply comes to setServerPicture(). */
    private fetchServerPicture = (fileName: string) => {
        const picture = this._serverPictures.get(fileName);
        if (picture !== undefined) {
            // the oldest one is the first
            this._serverPictures.delete(fileName);
            this._serverPictures.set(fileName, picture);
        }
        const isKnown = picture !== undefined && (picture.content !== "" || Date.now() - picture.time < readAgainTime);
        if (!this.isServerFile(fileName) || isKnown || this._requestedPictures.has(fileName)) {
            return;
        }
        this._requestedPictures.add(fileName);
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("get-media-content", {
            fullFileName: fileName,
            widgetKey: this.getWidgetKey(),
            displayWindowId: displayWindowClient.getWindowId(),
        });
    }

    setServerPicture = (fileName: string, content: string) => {
        const pictures = this._serverPictures;
        const now = Date.now();
        this._requestedPictures.delete(fileName);
        pictures.delete(fileName);
        pictures.set(fileName, { content, time: now });
        let size = 0;
        pictures.forEach((picture) => { size += picture.content.length; });
        for (const [oldFileName, picture] of pictures) {
            // this one would be asked for again anyway
            const isOldFailure = picture.content === "" && now - picture.time >= readAgainTime;
            // the picture on the screen stays, also when it is older than those that were still on their way
            if (oldFileName !== this._shownPicture && (size > maxServerPicturesSize || isOldFailure)) {
                size -= picture.content.length;
                pictures.delete(oldFileName);
            }
        }
    }

    /** The replies to the requests that are still on their way got lost. */
    handleIpcReconnected = () => {
        const fileNames = [...this._requestedPictures];
        this._requestedPictures.clear();
        fileNames.forEach(this.fetchServerPicture);
    }

    /**
     * calculate the file name: compare the PV value with the this._itemValues
     * then resolve the corresponding this._itemNames (image names)
     * 
     * in editing mode, and if the widget has no PV, it is the first image
     *
     * @returns index -1 if there is no corresponding image, for example because the PV is disconnected or its value is
     *          not a number, then the fallback image is shown
     */
    calcFileName = (): { index: number, value: number | undefined, fileName: string } => {
        const isEditing = g_widgets1.isEditing();
        const channelValue = isEditing ? undefined : this._getChannelValue(true);
        const isPhoebus = isPhoebusWidget(this);
        const value = isPhoebus ? calcSymbolIndex(channelValue) : typeof channelValue === "number" ? channelValue : undefined;
        let index = 0;
        if (value !== undefined) {
            index = this.getItemValues().indexOf(value);
        } else if (!isEditing && this.getChannelNamesLevel0()[0]) {
            index = -1;
        }
        const itemName = this.getItemNames()[index];
        if (itemName === undefined) {
            return { index: -1, value: value, fileName: "" };
        }
        return { index: index, value: value, fileName: isPhoebus && itemName === "" ? "" : this.resolveFileName(itemName) };
    };

    handleSelectAFile = (options: Record<string, any>, fileName: string) => {
        const itemIndex = options["itemIndex"];
        if (itemIndex !== undefined) {
            const sidebar = this.getSidebar();
            if (typeof itemIndex === "number" && sidebar !== undefined && sidebar instanceof SymbolSidebar) {
                sidebar.setBeingUpdatedItemIndex(itemIndex);
                sidebar.updateFromWidget(undefined, "select-a-file", fileName);
            }
        } else {
            this.getSidebar()?.updateFromWidget(undefined, "select-a-file-fallback-image", fileName);
        }
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Symbol_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultSymbolTdl.type);
        return structuredClone({
            ...defaultSymbolTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Symbol.generateDefaultTdl;

    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        result["itemValues"] = structuredClone(this.getItemValues());
        result["itemNames"] = structuredClone(this.getItemNames());
        return result;
    }

    // --------------------- getters -------------------------

    getItemNames() {
        return this._itemNames;
    };

    getItemValues() {
        return this._itemValues;
    };

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new SymbolSidebar(this);
        }
    }
}
