import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { FileBrowserSidebar } from "./FileBrowserSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary"
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import { IpcDispWinToMainProc, IpcMainProcToDispWin, type_folder_content, type_single_file_folder } from "../../../common/types/IpcEventArgType";
import { defaultFontSize, defaultFontFamily } from "../../../common/GlobalVariables";
import { defaultFileBrowserTdl, type_FileBrowser_tdl } from "../../../common/types/type_widget_tdl";
import { EpicsDate } from "../../../common/EpicsDate";
import { getLeafName, getParentFolder, isAbsoluteFilePath, joinFilePath } from "../../../common/filePath";
import { findStartFolder } from "./findStartFolder";
import { compareNames, getFileKind, getFreeName, isDisplayFile, isOpenableFile } from "./folderItems";

enum type_sorting_method {
    time_ascending,
    time_decending,
    name_ascending,
    name_decending,
    size_ascending,
    size_decending,
}

/** Takes the place of the folder path while the bookmarks are listed. */
const BOOKMARKS_PATH = "bookmarks-ABCD";

const NO_ITEM: type_single_file_folder = {
    name: "", // only the name
    type: "file",
    size: -1,
    timeModified: -1,
};

/** The preview shows a picture for these files only. */
const hasPreview = (item: type_single_file_folder) => {
    return item["type"] === "file" && /\.(tdl|bob)$/i.test(item["name"]);
};

/** Windows may return a different spelling of the drive, separators or letter case. */
const bookmarkKey = (path: string) => {
    return isAbsoluteFilePath(path) && !path.startsWith("/") ? path.replaceAll("/", "\\").toLowerCase() : path;
};

export class FileBrowser extends BaseWidget {

    /**
     * The folder that the user has asked for, or `BOOKMARKS_PATH`. The path in the TDL is only the folder
     * to start with. It does not follow the user, otherwise browsing would change the saved display.
     */
    private _folderPath: string;
    /** The folder that the list belongs to. It stays the old one while another folder is being read. */
    private _listedFolderPath: string = "";
    /** A bookmark may be a folder even when its name ends in a file extension. */
    private readonly _bookmarkTypes = new Map<string, type_single_file_folder["type"]>();

    _folderContent: type_folder_content = [];

    _selectedItem: type_single_file_folder = NO_ITEM;

    private readonly _tableViewport = React.createRef<HTMLDivElement>();
    private _bookmarkCheck?: { item: type_single_file_folder, open: boolean, verified: boolean };

    private _itemNameBeingEdited: boolean = false;

    private _sortingMethod: type_sorting_method = type_sorting_method.name_ascending;
    filterText: string = "";
    onlyShowTdmFiles: boolean = true;
    /** The file whose picture was asked for last. Pictures of other files come too late and are not shown. */
    private _thumbnailFileName: string = "";
    readonly _modal: boolean;

    forceUpdate = (_input: {}) => { };
    forceUpdateTable = (_input: {}) => { };
    forceUpdateButtons = (_input: {}) => { };
    setThumbnail = (_image: string) => { };
    setFolderPathInput = (_folderPath: string, _expected?: string) => { };

    constructor(widgetTdl: type_FileBrowser_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");

        this._modal = widgetTdl["text"]["modal"];
        this._folderPath = this.getText()["path"];
    }

    override jobsAsEditingModeBegins() {
        super.jobsAsEditingModeBegins();
        this.setItemNameBeingEdited(false);
        this._bookmarkCheck = undefined;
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
                <>
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this._sidebar?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={{ ...this.getElementBodyRawStyle(), overflow: "hidden", }}>
                <this._ElementArea></this._ElementArea>
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const style: React.CSSProperties = {
            display: "inline-flex",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            userSelect: "none",
            whiteSpace: this.getAllText().wrapWord ? "normal" : "pre",
            justifyContent: this.getAllText().horizontalAlign,
            alignItems: this.getAllText().verticalAlign,
            fontFamily: this.getAllStyle().fontFamily,
            fontSize: this.getAllStyle().fontSize,
            fontStyle: this.getAllStyle().fontStyle,
            fontWeight: this.getAllStyle().fontWeight,
            outline: this._getElementAreaRawOutlineStyle(),
            color: this._getElementAreaRawTextStyle(),
            backgroundColor: "rgba(255, 0, 0, 0)",
            overflow: "hidden",
            pointerEvents: "auto",
        }

        return (
            <div
                style={style}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementFileBrowser></this._ElementFileBrowser>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    _ElementFileBrowser = () => {
        const [, forceUpdate] = React.useState({});

        this.forceUpdate = forceUpdate;

        const isEditing = g_widgets1.isEditing();
        React.useEffect(() => {
            if (!isEditing) {
                this.openStartFolder();
            }
        }, [isEditing]);

        React.useEffect(() => {
            window.addEventListener("mousedown", this.endRenameOnMouseDown);
            return () => {
                window.removeEventListener("mousedown", this.endRenameOnMouseDown);
            };
        }, []);

        return (
            <div
                style={{
                    backgroundColor: "rgba(255, 255, 255, 1)",
                    width: "100%",
                    height: "100%",
                    paddingTop: 30,
                    paddingLeft: 30,
                    paddingBottom: 30,
                    paddingRight: 30,
                    display: "inline-flex",
                    justifyContent: "space-between",
                    flexDirection: "column",
                    boxSizing: "border-box",
                    overflow: "hidden",
                }}
            >
                <div style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    width: "100%",
                    flexShrink: 1,
                    overflow: "hidden",
                    maxHeight: "100%",
                }}>
                    <this._ElementHeader></this._ElementHeader>
                    <div style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        width: "100%",
                        flexShrink: 1,
                        maxHeight: "100%",
                        overflowY: "auto",
                        overflowX: "hidden",
                    }}>
                        <this._ElementTable></this._ElementTable>
                        <this._ElementThumbnail></this._ElementThumbnail>
                    </div>
                </div>
                <this._ElementWindowOperations></this._ElementWindowOperations>
            </div>
        )
    }

    _ElementHeader = () => {
        return (
            <div style={{
                display: "inline-flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "flex-start",
                width: "100%",
                flexShrink: 0,
            }}>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    marginBottom: 10,
                    width: "100%",
                }}>
                    <div style={{ fontSize: 30 }}>
                        File Browser for &nbsp;
                    </div>
                    <this._ElementFolderPath></this._ElementFolderPath>
                </div>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    marginBottom: 5,
                    width: "100%",
                }}>
                    <this._ElementFilter></this._ElementFilter>
                    <this._ElementBookmarks></this._ElementBookmarks>
                    <this._ElementOnlyShowTdmFiles></this._ElementOnlyShowTdmFiles>
                </div>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    marginBottom: 5,
                    width: "100%",
                }}>
                    <this._ElementRefreshFolder></this._ElementRefreshFolder>
                    <this._ElementGoToParentFolder></this._ElementGoToParentFolder>
                    <this._ElementRenameItem></this._ElementRenameItem>
                    <this._ElementCreateTdlFile></this._ElementCreateTdlFile>
                    <this._ElementCreateFolder></this._ElementCreateFolder>
                </div>
            </div>
        )
    }

    _ElementFolderPath = () => {
        const [folderPath, setFolderPath] = React.useState(this.getFolderPath());
        this.setFolderPathInput = (path, expected) => {
            setFolderPath(current => expected === undefined || current === expected ? path : current);
        };
        const elementRef = React.useRef<HTMLInputElement>(null);
        return (
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (folderPath !== BOOKMARKS_PATH && !g_widgets1.isEditing()) {
                        this.goToFolder(folderPath);
                    }
                }}
                style={{
                    width: "100%",
                    flexGrow: 1,
                }}
            >
                <input
                    ref={elementRef}
                    style={{
                        fontSize: 30,
                        width: "100%",
                        outline: "none",
                        border: "none",
                    }}
                    type={"text"}
                    value={folderPath === BOOKMARKS_PATH ? "bookmarks" : folderPath}
                    onChange={(event) => {
                        event.preventDefault();
                        this._bookmarkCheck = undefined;
                        // The address can also be reached by Tab, without a click that ends Rename.
                        if (this.getItemNameBeingEdited()) {
                            this.setItemNameBeingEdited(false);
                            this.forceUpdateTable({});
                        }
                        setFolderPath(event.target.value);
                    }}
                    spellCheck={false}
                    onMouseEnter={() => {
                        if (elementRef.current !== null) {
                            elementRef.current.style["color"] = "rgba(255,0,0,1)";
                        }
                    }}
                    onMouseLeave={() => {
                        if (elementRef.current !== null && document.activeElement !== elementRef.current) {
                            elementRef.current.style["color"] = "rgba(0,0,0,1)";
                        }
                    }}
                    onFocus={() => {
                        if (elementRef.current !== null) {
                            elementRef.current.style["color"] = "rgba(255,0,0,1)";
                        }
                    }}

                    onBlur={() => {
                        if (elementRef.current !== null) {
                            elementRef.current.style["color"] = "rgba(0,0,0,1)";
                        }
                    }}
                >
                </input>
            </form>
        )
    }

    _ElementFilter = () => {
        return (
            <form onSubmit={(event) => { event.preventDefault() }}
                style={{
                    marginRight: 15,
                }}
            >
                Filter: &nbsp;
                <input
                    type="text"
                    value={this.filterText}
                    onChange={(event) => {
                        this.filterText = event.target.value;
                        this.updateSelection();
                        this.forceUpdate({});
                    }}
                    style={{
                        outline: "none",
                        borderRadius: 0,
                        border: "solid 1px rgba(100, 100, 100, 1)",
                    }}
                >
                </input>
            </form>
        )
    }

    _ElementOnlyShowTdmFiles = () => {

        const [checked, setChecked] = React.useState(this.onlyShowTdmFiles);

        return (
            <form onSubmit={(event) => {
                event.preventDefault();
            }}
                style={{
                    display: "inline-flex",
                    justifyContent: "flex-start",
                    alignItems: "center",
                }}
            >
                Only show TDM related files:
                <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                        setChecked(!checked);
                        this.onlyShowTdmFiles = !this.onlyShowTdmFiles;
                        this.updateSelection();
                        this.forceUpdate({});
                    }}
                >
                </input>
            </form>
        )
    }

    /** A button in the header. The buttons are not shown together with the bookmarks. */
    _ElementHeaderButton = ({ onMouseDown, text, id }: { onMouseDown: () => void, text: string, id: string }) => {
        const [isHovered, setIsHovered] = React.useState(false);
        const isShown = this._listedFolderPath !== BOOKMARKS_PATH;
        return (
            <div
                onMouseDown={(event) => {
                    // while the display is being edited, a click only selects the widget
                    if (event.button === 0 && isShown && !g_widgets1.isEditing()) {
                        onMouseDown();
                    }
                }}
                style={{
                    fontSize: defaultFontSize,
                    cursor: isShown ? "pointer" : "default",
                    marginRight: 10,
                    opacity: !isShown ? 0 : isHovered ? 0.8 : 1,
                    backgroundColor: isShown && isHovered ? "rgba(200, 200, 200, 1)" : "rgba(200, 200, 200, 0)",
                    padding: 5,
                    paddingLeft: 8,
                    paddingRight: 8,
                    borderRadius: 4,
                }}
                id={id}
                onMouseEnter={() => { setIsHovered(true); }}
                onMouseLeave={() => { setIsHovered(false); }}
            >
                {text}
            </div>
        )
    }

    _ElementBookmarks = () => {
        return (
            <this._ElementHeaderButton
                onMouseDown={this.goToBookmarks}
                text={"Bookmarks"}
                id={"Bookmarks"}
            ></this._ElementHeaderButton>
        )
    }

    _ElementRefreshFolder = () => {
        return (
            <this._ElementHeaderButton
                onMouseDown={() => {
                    // the path box may contain a path that was not entered
                    this.setFolderPath(this.getFolderPath());
                    this.clearThumbnail();
                    this.fetchFolderContent();
                }}
                text={"Refresh"}
                id={"Refresh"}
            ></this._ElementHeaderButton>
        )
    }

    _ElementGoToParentFolder = () => {
        return (
            <this._ElementHeaderButton
                onMouseDown={this.goToParentFolder}
                text={"Up"}
                id={"Up"}
            ></this._ElementHeaderButton>
        )
    }

    _ElementRenameItem = () => {
        return (
            <this._ElementHeaderButton
                onMouseDown={this.changeSelectedItemName}
                text={"Rename"}
                id={this.getRenameButtonId()}
            ></this._ElementHeaderButton>
        )
    }

    _ElementCreateTdlFile = () => {
        return (
            <this._ElementHeaderButton
                onMouseDown={this.createTdlFile}
                text={"Create TDL File"}
                id={"Create TDL File"}
            ></this._ElementHeaderButton>
        )
    }

    _ElementCreateFolder = () => {
        return (
            <this._ElementHeaderButton
                onMouseDown={this.createFolder}
                text={"Create Folder"}
                id={"Create Folder"}
            ></this._ElementHeaderButton>
        )
    }

    _ElementTable = () => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdateTable = forceUpdate;

        this.sortFolderContent();
        const isBookmarks = this._listedFolderPath === BOOKMARKS_PATH;

        return (
            <div ref={this._tableViewport} style={{
                overflow: "auto",
                width: "65%",
                backgroundColor: "rgba(0, 200, 200, 0)",
            }}>
                <table
                    tabIndex={0} // Make the table focusable
                    style={{
                        borderCollapse: "collapse",
                        tableLayout: "fixed",
                        marginBottom: 50,
                        outline: "none",
                    }}
                    onKeyDown={this.handleKeyDownOnTable}
                >
                    <thead>
                        <tr style={{ textAlign: "left", backgroundColor: "rgba(220, 220, 220, 1)" }}>
                            <th style={{
                                paddingTop: 3,
                                paddingBottom: 3,
                                paddingLeft: 4,
                                paddingRight: 4,
                                maxWidth: '50em',
                                display: "inline-flex",
                                justifyContent: 'center',
                                alignItems: "center",
                            }}
                                onMouseDown={(event) => {
                                    event.preventDefault();
                                    if (event.button !== 0) {
                                        return;
                                    }
                                    if (this.getSortingMethod() === type_sorting_method.name_ascending) {
                                        this.setSortingMethod(type_sorting_method.name_decending);
                                    } else {
                                        this.setSortingMethod(type_sorting_method.name_ascending);
                                    }
                                    this.forceUpdate({});
                                }}
                            >
                                Name &nbsp;
                                {this.getSortingMethod() === type_sorting_method.name_ascending ?
                                    <img src={`${getBasePath()}/webpack/resources/webpages/arrowUp-thin.svg`} style={{ width: defaultFontSize * 0.6 }}></img>
                                    :
                                    this.getSortingMethod() === type_sorting_method.name_decending ?
                                        <img src={`${getBasePath()}/webpack/resources/webpages/arrowDown-thin.svg`} style={{ width: defaultFontSize * 0.6 }}></img>
                                        :
                                        null
                                }
                            </th>
                            {isBookmarks ? null :
                                <>
                                    <th style={{
                                        paddingTop: 3,
                                        paddingBottom: 3,
                                        paddingLeft: 4,
                                        paddingRight: 4,
                                    }}
                                        onMouseDown={(event) => {
                                            event.preventDefault();
                                            if (event.button !== 0) {
                                                return;
                                            }
                                            if (this.getSortingMethod() === type_sorting_method.time_ascending) {
                                                this.setSortingMethod(type_sorting_method.time_decending);
                                            } else {
                                                this.setSortingMethod(type_sorting_method.time_ascending);
                                            }
                                            this.forceUpdate({});
                                        }}

                                    >
                                        Date Modified &nbsp;
                                        {this.getSortingMethod() === type_sorting_method.time_ascending ?
                                            <img src={`${getBasePath()}/webpack/resources/webpages/arrowUp-thin.svg`} style={{ width: defaultFontSize * 0.6 }}></img>
                                            :
                                            this.getSortingMethod() === type_sorting_method.time_decending ?
                                                <img src={`${getBasePath()}/webpack/resources/webpages/arrowDown-thin.svg`} style={{ width: defaultFontSize * 0.6 }}></img>
                                                :
                                                null
                                        }
                                    </th>
                                    <th style={{
                                        paddingTop: 3,
                                        paddingBottom: 3,
                                        paddingLeft: 4,
                                        paddingRight: 4,
                                    }}
                                        onMouseDown={(event) => {
                                            event.preventDefault();
                                            if (event.button !== 0) {
                                                return;
                                            }
                                            if (this.getSortingMethod() === type_sorting_method.size_ascending) {
                                                this.setSortingMethod(type_sorting_method.size_decending);
                                            } else {
                                                this.setSortingMethod(type_sorting_method.size_ascending);
                                            }
                                            this.forceUpdate({});
                                        }}
                                    >
                                        Size &nbsp;
                                        {this.getSortingMethod() === type_sorting_method.size_ascending ?
                                            <img src={`${getBasePath()}/webpack/resources/webpages/arrowUp-thin.svg`} style={{ width: defaultFontSize * 0.6 }}></img>
                                            :
                                            this.getSortingMethod() === type_sorting_method.size_decending ?
                                                <img src={`${getBasePath()}/webpack/resources/webpages/arrowDown-thin.svg`} style={{ width: defaultFontSize * 0.6 }}></img>
                                                :
                                                null
                                        }
                                    </th>
                                    <th style={{
                                        paddingTop: 3,
                                        paddingBottom: 3,
                                        paddingLeft: 4,
                                        paddingRight: 4,
                                    }}>
                                        Kind
                                    </th>
                                </>
                            }
                        </tr>
                    </thead>
                    <tbody>
                        {this.getFolderContent().filter(this.isRowVisible).map((element: type_single_file_folder) => {
                            const isSelected = this.getSelectedItem()["name"] === element["name"];
                            return (
                                <this._ElementTableRow
                                    key={element["name"]}
                                    element={element}
                                    isSelected={isSelected}
                                    isBeingRenamed={isSelected && this.getItemNameBeingEdited()}
                                    isBookmarks={isBookmarks}
                                >
                                </this._ElementTableRow>
                            )
                        })}
                    </tbody>
                </table>
            </div>
        )
    }

    // a folder can have thousands of rows, only those that change are drawn again
    _ElementTableRowRaw = ({ element, isSelected, isBeingRenamed, isBookmarks }: { element: type_single_file_folder, isSelected: boolean, isBeingRenamed: boolean, isBookmarks: boolean }) => {
        const elementRef = React.useRef<HTMLTableRowElement>(null);
        React.useLayoutEffect(() => {
            const viewport = this._tableViewport.current;
            if (!isSelected || !elementRef.current || !viewport) {
                return;
            }
            // Scroll only this list, even when the browser is part of a larger display.
            const row = elementRef.current.getBoundingClientRect();
            const top = viewport.getBoundingClientRect().top;
            const bottom = top + viewport.clientHeight;
            if (row.top < top) {
                // the column titles are above the first row
                viewport.scrollTop = elementRef.current.previousElementSibling === null ? 0 : viewport.scrollTop - (top - row.top);
            } else if (row.bottom > bottom) {
                viewport.scrollTop += row.bottom - bottom;
            }
        }, [isSelected, isBeingRenamed]);
        const backgroundColor = isSelected ? "rgba(200, 200, 200, 1)" : "rgba(220, 220, 220, 0)";
        const fileKind = getFileKind(element["name"], element["type"]);
        const symbol = element["type"] === "folder" ? "folder-symbol.svg" : hasPreview(element) ? "icon-macos.png" : "document-symbol.svg";

        return (
            <tr
                ref={elementRef}
                style={{
                    backgroundColor: backgroundColor,
                }}
                onMouseEnter={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["backgroundColor"] = "rgba(200, 200, 200, 1)";
                    }
                }}
                onMouseLeave={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["backgroundColor"] = backgroundColor;
                    }
                }}

                onMouseDown={() => {
                    if (!g_widgets1.isEditing() && element["name"] !== this.getSelectedItem()["name"]) {
                        this.selectItem(element);
                    }
                }}

                onDoubleClick={() => {
                    this.openItem(element);
                }}
            >
                <td style={{
                    color: "rgba(0,0,0,1)",
                    paddingTop: 3,
                    paddingBottom: 3,
                    paddingLeft: 4,
                    paddingRight: 15,
                    maxWidth: '50em',
                    borderTopLeftRadius: 3,
                    borderBottomLeftRadius: 3,
                    opacity: fileKind === "File" ? 0.5 : 1,
                }}>
                    <div style={{
                        display: "inline-flex",
                        justifyContent: "flex-start",
                        alignItems: "center",
                        padding: 0,
                        textOverflow: "ellipsis",
                        maxWidth: "100%",
                        overflow: "hidden",
                    }}>
                        <img src={`${getBasePath()}/webpack/resources/webpages/${symbol}`}
                            style={{ width: defaultFontSize, height: defaultFontSize }}
                        >
                        </img>
                        &nbsp;
                        {isBeingRenamed ?
                            <this._ElementRenameBox name={element["name"]}></this._ElementRenameBox>
                            :
                            <div style={{
                                display: "inline-flex",
                                justifyContent: "center",
                                alignItems: "center",
                                width: "100%",
                            }}>
                                {element["name"]}
                            </div>
                        }
                    </div>
                </td>
                {isBookmarks ? null :
                    <>
                        <td style={{
                            paddingTop: 3,
                            paddingBottom: 3,
                            paddingLeft: 4,
                            paddingRight: 15,
                        }}>
                            {EpicsDate.fromUnixTimeMs(element["timeModified"]).toString()}
                        </td>
                        <td style={{
                            paddingTop: 3,
                            paddingBottom: 3,
                            paddingLeft: 4,
                            paddingRight: 15,
                        }}>
                            {this.getFileSize(element["size"])}
                        </td>
                        <td style={{
                            paddingTop: 3,
                            paddingBottom: 3,
                            paddingLeft: 4,
                            paddingRight: 4,
                            borderTopRightRadius: 3,
                            borderBottomRightRadius: 3,
                        }}>
                            {fileKind}
                        </td>
                    </>
                }
            </tr>
        )
    }

    _ElementTableRow = React.memo(this._ElementTableRowRaw);

    /** It exists only while the name is being edited, so it always starts with the present name. */
    _ElementRenameBox = ({ name }: { name: string }) => {
        const [newName, setNewName] = React.useState(name);
        return (
            <form
                style={{
                    width: "100%",
                }}
                onSubmit={(event) => {
                    event.stopPropagation();
                    event.preventDefault();
                    if (!this.getItemNameBeingEdited() || !this.canRename(name)) {
                        return;
                    }
                    this.setItemNameBeingEdited(false);
                    this.forceUpdate({});
                    if (newName !== name) {
                        // The name in the list changes when the main process confirms it.
                        this.sendFileBrowserCommand({
                            command: "change-item-name",
                            folder: this._listedFolderPath,
                            oldName: name,
                            newName: newName,
                        });
                    }
                }}
                onDoubleClick={(event) => {
                    event.stopPropagation();
                }}
            >
                <input
                    style={{
                        outline: "none",
                        border: "none",
                        padding: 0,
                        fontSize: defaultFontSize,
                        fontFamily: defaultFontFamily,
                        width: "100%",
                    }}
                    id={this.getRenameBoxId()}
                    spellCheck={false}
                    value={newName}
                    onChange={(event) => {
                        setNewName(event.target.value);
                    }}
                >
                </input>
            </form>
        )
    }

    _ElementThumbnail = () => {
        const blankImage = `${getBasePath()}/webpack/resources/webpages/blank.svg`;
        const [thumbnail, setThumbnail] = React.useState(blankImage);
        this.setThumbnail = setThumbnail;

        return (
            <div
                style={{
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    width: "35%",
                    overflow: "hidden",
                    backgroundColor: "rgba(200, 200, 0, 0)",
                }}>
                <img src={thumbnail} style={{
                    width: "auto",
                    height: "auto",
                    maxWidth: "95%",
                    maxHeight: "95%",
                    objectFit: "contain",
                    borderRadius: 5,
                    border: thumbnail === blankImage ? "none" : "solid 1px rgba(150, 150, 150, 1)",
                }}
                >
                </img>
            </div>
        )
    }

    _ElementWindowOperations = () => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdateButtons = forceUpdate;

        if (this.getModal() === true) {
            return (
                <div style={{
                    bottom: 10,
                    maxHeight: "100%",
                    flexShrink: 0,
                    boxSizing: "border-box",
                    overflow: "auto",
                }}>
                    {/* close the modal window */}
                    <ElementRectangleButton
                        handleMouseDown={this.closeWindow}
                    >
                        Cancel
                    </ElementRectangleButton>

                    &nbsp;&nbsp;

                    {/* open button */}
                    <ElementRectangleButton
                        defaultBackgroundColor={this.getSelectedItem()["name"] === "" ? "rgba(180, 180, 180, 1)" : "rgba(65, 115, 183, 1)"}
                        highlightBackgroundColor={this.getSelectedItem()["name"] === "" ? "rgba(180, 180, 180, 1)" : "rgba(65, 115, 183, 0.8)"}
                        handleMouseDown={() => {
                            this.openItem(this.getSelectedItem());
                        }}
                    >
                        Open
                    </ElementRectangleButton>
                </div>
            )
        } else {
            return null;
        }
    }

    // -------------------- folder ----------------

    /** Show the bookmarks. If there are none, show the folder in the TDL. If it is not set, find one. */
    private openStartFolder = () => {
        if (this.getBookmarks().length > 0) {
            this.goToBookmarks();
            return;
        }
        const startFolder = this.getText()["path"];
        // the internal name of the bookmarks is in some old files
        const isFolderSet = startFolder !== "" && startFolder !== BOOKMARKS_PATH;
        this.goToFolder(isFolderSet ? startFolder : findStartFolder(g_widgets1.getRoot().getDisplayWindowClient()));
    }

    private goToFolder = (folderPath: string) => {
        this.setFolderPath(folderPath);
        this.clearSelection();
        this.forceUpdate({});
        this.fetchFolderContent();
    }

    private goToBookmarks = () => {
        this.setFolderPath(BOOKMARKS_PATH);
        this.clearSelection();
        this.updateFolderContent(this.getBookmarks());
    }

    private goToParentFolder = () => {
        if (this.getFolderPath() !== BOOKMARKS_PATH) {
            this.goToFolder(getParentFolder(this.getFolderPath()));
        }
    }

    /** In web mode the main process allows only the bookmarks and the folders with displays. */
    private fetchFolderContent = () => {
        if (this.getFolderPath() === BOOKMARKS_PATH) {
            return;
        }
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("fetch-folder-content", {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            folderPath: this.getFolderPath(),
        });
    }

    handleFetchFolderContentReply = (message: IpcMainProcToDispWin["fetch-folder-content-reply"]) => {
        if (message["folderPath"] !== this.getFolderPath()) {
            // the user has gone on to another folder
            return;
        }
        if (message["success"] === false) {
            // Go back to the folder that is still listed. The path box keeps its text, so that it can be corrected.
            if (this._listedFolderPath !== "") {
                this._folderPath = this._listedFolderPath;
            }
            this.forceUpdate({});
            return;
        }
        const resolvedFolderPath = message["resolvedFolderPath"];
        // Resolve the listed path even if the user has already typed a different one.
        if (resolvedFolderPath !== undefined && resolvedFolderPath !== this.getFolderPath()) {
            this._folderPath = resolvedFolderPath;
            this.setFolderPathInput(resolvedFolderPath, message["folderPath"]);
        }
        this.rememberBookmarkTypes(this.getFolderPath(), message.folderContent);
        this.updateFolderContent(message["folderContent"]);
    }

    /** The content of the present folder */
    private updateFolderContent = (folderContent: type_folder_content) => {
        if (this._listedFolderPath !== this.getFolderPath()) {
            // something can be selected in the previous folder while this one is being read
            this.clearSelection();
        }
        this._listedFolderPath = this.getFolderPath();
        this.setFolderContent(folderContent);
        this.updateSelection();
        this.forceUpdate({});
    }

    sortFolderContent = () => {
        const folderContent = this.getFolderContent();

        if (this.getSortingMethod() === type_sorting_method.name_ascending) {
            folderContent.sort((a, b) => { return compareNames(a.name, b.name) })
        } else if (this.getSortingMethod() === type_sorting_method.name_decending) {
            folderContent.sort((a, b) => { return compareNames(b.name, a.name) })
        } else if (this.getSortingMethod() === type_sorting_method.time_ascending) {
            folderContent.sort((a, b) => { return a.timeModified - b.timeModified })
        } else if (this.getSortingMethod() === type_sorting_method.time_decending) {
            folderContent.sort((a, b) => { return -a.timeModified + b.timeModified })
        } else if (this.getSortingMethod() === type_sorting_method.size_ascending) {
            folderContent.sort((a, b) => { return a.size - b.size })
        } else if (this.getSortingMethod() === type_sorting_method.size_decending) {
            folderContent.sort((a, b) => { return b.size - a.size })
        }
    }

    getBookmarks = (): type_single_file_folder[] => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const bookmarks = displayWindowClient.getProfileEntry("EPICS Custom Environment", "File Browser Bookmarks");
        if (!Array.isArray(bookmarks)) {
            return [];
        }

        const result: type_single_file_folder[] = [];
        const seen = new Set<string>();
        for (const row of bookmarks) {
            // somebody may have written only the path
            const bookmarkPath: unknown = Array.isArray(row) ? row[0] : row;
            // a new row in the profile editor is blank
            if (typeof bookmarkPath === "string" && bookmarkPath.trim() !== "" && !seen.has(bookmarkPath)) {
                seen.add(bookmarkPath);
                result.push({
                    name: bookmarkPath,
                    // a folder can also have a dot in its name
                    type: this._bookmarkTypes.get(bookmarkKey(bookmarkPath)) ?? (isOpenableFile(bookmarkPath) ? "file" : "folder"),
                    size: 0,
                    timeModified: 0,
                });
            }
        }
        return result;
    }

    /** Only the types of configured bookmarks need to survive a listing. */
    private rememberBookmarkTypes = (path: string, items: type_folder_content) => {
        const parent = bookmarkKey(path);
        const children = new Map<string, string>();
        for (const { name } of this.getBookmarks()) {
            const key = bookmarkKey(name);
            if (key === parent) {
                this._bookmarkTypes.set(key, "folder");
            } else if (getParentFolder(key) === parent) {
                this._bookmarkTypes.delete(key);
                children.set(getLeafName(key), key);
            }
        }
        if (children.size === 0) {
            return;
        }
        const windows = isAbsoluteFilePath(path) && !path.startsWith("/");
        for (const item of items) {
            const key = children.get(windows ? item.name.toLowerCase() : item.name);
            if (key !== undefined) {
                this._bookmarkTypes.set(key, item.type);
            }
        }
    }

    // -------------------- rows and selection ----------------

    /** The table and the arrow keys must agree on this, otherwise the keys skip rows. */
    private isRowVisible = (item: type_single_file_folder) => {
        const isShownKind = this.onlyShowTdmFiles === false || item["type"] === "folder" || isDisplayFile(item["name"])
            // somebody has chosen them
            || this._listedFolderPath === BOOKMARKS_PATH;
        return isShownKind && item["name"].toLowerCase().includes(this.filterText.toLowerCase());
    }

    private handleKeyDownOnTable = (event: React.KeyboardEvent) => {
        // the rename box is inside the table
        if (g_widgets1.isEditing() || this.getItemNameBeingEdited()) {
            return;
        }

        if (event.key === "Enter") {
            // same as double click on table row
            this.openItem(this.getSelectedItem());
        } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            // The selected row controls how far to scroll.
            event.preventDefault();
            if (event.key === "ArrowDown") {
                this.moveSelection(1);
            } else if (event.altKey === true || event.metaKey === true) {
                this.goToParentFolder();
            } else {
                this.moveSelection(-1);
            }
        }
    }

    private moveSelection = (step: 1 | -1) => {
        const folderContent = this.getFolderContent();
        const selectedItemIndex = folderContent.findIndex(item => item["name"] === this.getSelectedItem()["name"]);
        for (let index = selectedItemIndex + step; index >= 0 && index < folderContent.length; index += step) {
            if (this.isRowVisible(folderContent[index])) {
                this.selectItem(folderContent[index]);
                return;
            }
        }
    }

    /** After a failed read the path box has the path of the other folder until an item of the listed folder is used. */
    private showListedFolderPath = () => {
        if (this._listedFolderPath === this.getFolderPath()) {
            this.setFolderPathInput(this.getFolderPath());
        }
    }

    private selectItem = (item: type_single_file_folder) => {
        this._bookmarkCheck = undefined;
        this.showListedFolderPath();
        this.setSelectedItem(item);
        this.forceUpdateTable({});
        this.forceUpdateButtons({});
        this.clearThumbnail();
        this.fetchThumbnail(item);
    }

    /** The rows have changed. The selected item can have changed, too, or it is not visible any more. */
    private updateSelection = () => {
        const name = this.getSelectedItem()["name"];
        if (name === "") {
            return;
        }
        const item = this.getFolderContent().find(item => item["name"] === name);
        if (item !== undefined && this.isRowVisible(item)) {
            this.setSelectedItem(item);
            if (this._thumbnailFileName !== "" && (!hasPreview(item) || this._thumbnailFileName !== this.getFullName(item))) {
                this.clearThumbnail();
            }
            if (this._thumbnailFileName === "") {
                this.fetchThumbnail(item);
            }
        } else {
            this.clearSelection();
        }
    }

    private clearSelection = () => {
        this._bookmarkCheck = undefined;
        this.setSelectedItem(NO_ITEM);
        this.setItemNameBeingEdited(false);
        this.forceUpdateButtons({});
        this.clearThumbnail();
    }

    getFileSize = (rawSize: number) => {
        if (rawSize < 1024) {
            return `${rawSize} Bytes`;
        } else if (rawSize >= 1024 && rawSize < 1024 * 1024) {
            return `${(rawSize / 1024).toFixed(1)} kB`;
        } else if (rawSize >= 1024 * 1024 && rawSize < 1024 * 1024 * 1024) {
            return `${(rawSize / 1024 / 1024).toFixed(1)} MB`;
        } else if (rawSize >= 1024 * 1024 * 1024) {
            return `${(rawSize / 1024 / 1024 / 1024).toFixed(1)} GB`;
        } else {
            return "?"
        }
    }

    // -------------------- open a folder or a file ----------------

    /** Go into the folder, or open the file if TDM can do that. */
    private openItem = (item: type_single_file_folder) => {
        if (g_widgets1.isEditing() || item["name"] === "") {
            return;
        }
        const fullName = this.getFullName(item);
        if (item["type"] === "folder") {
            // clear filter
            this.filterText = "";
            this.goToFolder(fullName);
        } else if (isOpenableFile(fullName) && !this.waitForBookmark(item, true)) {
            this.showListedFolderPath();
            this.openFile(fullName);
        }
    }

    /** A display extension on a bookmark is a guess. Check the path itself before previewing or opening it. */
    private waitForBookmark = (item: type_single_file_folder, open: boolean) => {
        if (this._listedFolderPath !== BOOKMARKS_PATH || !isAbsoluteFilePath(item.name)) {
            return false;
        }
        const check = this._bookmarkCheck;
        if (check?.item === item) {
            // Enter or a double click can arrive while the preview is waiting.
            check.open ||= open;
            return !check.verified;
        }
        this._bookmarkCheck = { item, open, verified: false };
        this.sendFileBrowserCommand({ command: "check-bookmark", fullFileName: item.name });
        return true;
    }

    private handleBookmarkChecked = ({ fullFileName, success, bookmarkType }: IpcMainProcToDispWin["file-browser-command-reply"]) => {
        const check = this._bookmarkCheck;
        if (!check || check.verified || check.item.name !== fullFileName || g_widgets1.isEditing()) {
            return;
        }
        if (!success || !bookmarkType) {
            this._bookmarkCheck = undefined;
            // Only an explicit Open should report an inaccessible or missing file.
            if (check.open) {
                this.openFile(fullFileName);
            }
            return;
        }
        check.verified = true;
        this._bookmarkTypes.set(bookmarkKey(fullFileName), bookmarkType);
        if (bookmarkType === "folder") {
            const folder: type_single_file_folder = { ...check.item, type: bookmarkType };
            this.setFolderContent(this.getFolderContent().map(item => item === check.item ? folder : item));
            this.updateSelection();
            this.forceUpdateTable({});
            if (check.open) {
                this.openItem(folder);
            }
        } else {
            if (check.open) {
                this.openItem(check.item);
            }
            if (check.item === this.getSelectedItem() && (!check.open || !this.getModal())) {
                this.fetchThumbnail(check.item);
            }
        }
    }

    private openFile = (fullFileName: string) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const editable = displayWindowClient.getProfileEntry("EPICS Custom Environment", "Manually Opened TDL Editable");
        const mode = displayWindowClient.getProfileEntry("EPICS Custom Environment", "Manually Opened TDL Mode");

        displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
            tdlFileNames: [fullFileName],
            mode: typeof mode === "string" && mode.toLowerCase() === "editing" ? "editing" : "operating",
            editable: typeof editable === "string" && editable.toLowerCase() === "yes",
            macros: [],
            currentTdlFolder: this.getFolderPath(),
            windowId: displayWindowClient.getWindowId(),
            // the File Browser can also be a widget of a display
            openedByHand: true,
        });

        // close the modal window
        if (this.getModal() === true) {
            this.closeWindow();
        }
    }

    /** The bookmarks are full paths already. */
    private getFullName = (item: type_single_file_folder) => {
        return this._listedFolderPath === BOOKMARKS_PATH ? item["name"] : joinFilePath(this._listedFolderPath, item["name"]);
    }

    private closeWindow = () => {
        this._bookmarkCheck = undefined;
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("close-window", {
            displayWindowId: displayWindowClient.getWindowId()
        });
    }

    // -------------------- rename and create ----------------

    private canRename = (name: string) => {
        return !g_widgets1.isEditing() && name !== "" && name === this.getSelectedItem().name
            && this._listedFolderPath !== "" && this._listedFolderPath !== BOOKMARKS_PATH
            && this._listedFolderPath === this.getFolderPath();
    }

    changeSelectedItemName = () => {
        if (!this.canRename(this.getSelectedItem().name)) {
            return;
        }
        // After a failed read, the path box still has the path the user tried.
        this.showListedFolderPath();
        this.setItemNameBeingEdited(true);
        this.forceUpdate({});
    }

    /** A click outside of the rename box ends the renaming. */
    private endRenameOnMouseDown = (event: MouseEvent) => {
        const isOn = (elementId: string) => event.target === document.getElementById(elementId);
        if (this.getItemNameBeingEdited() === false || isOn(this.getRenameButtonId()) || isOn(this.getRenameBoxId())) {
            return;
        }
        this.setItemNameBeingEdited(false);
        this.forceUpdate({});
    }

    /** Several File Browsers can be in one display. */
    private getRenameButtonId = () => {
        return `element-rename-item-${this.getWidgetKey()}`;
    }

    private getRenameBoxId = () => {
        return `element-rename-box-${this.getWidgetKey()}`;
    }

    /**
     * A new item comes into the folder whose items are listed. After a failed read the path box still has the path of the
     * other folder. While another folder is being read, nobody can see where the item would go.
     *
     * @returns false if nothing can be created now
     */
    private prepareNewItem = (): boolean => {
        if (this._listedFolderPath !== "" && this._listedFolderPath !== this.getFolderPath()) {
            return false;
        }
        this.setFolderPathInput(this.getFolderPath());
        return true;
    }

    createTdlFile = () => {
        if (!this.prepareNewItem()) {
            return;
        }
        const names = this.getFolderContent().map(item => item["name"]);
        this.sendFileBrowserCommand({
            command: "create-tdl-file",
            fullFileName: joinFilePath(this.getFolderPath(), getFreeName(names, "Untitled-", ".tdl")),
        });
    }

    createFolder = () => {
        if (!this.prepareNewItem()) {
            return;
        }
        const names = this.getFolderContent().map(item => item["name"]);
        this.sendFileBrowserCommand({
            command: "create-folder",
            fullFolderName: joinFilePath(this.getFolderPath(), getFreeName(names, "Untitled-Folder-", "")),
        });
    }

    private sendFileBrowserCommand = (command: Omit<IpcDispWinToMainProc["file-browser-command"], "displayWindowId" | "widgetKey">) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("file-browser-command", {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            ...command,
        });
    }

    /** The main process has shown the error message, if there was one. */
    handleFileBrowserCommand = (message: IpcMainProcToDispWin["file-browser-command-reply"]) => {
        if (message["command"] === "check-bookmark") {
            this.handleBookmarkChecked(message);
        } else if (message["command"] === "change-item-name") {
            this.handleItemNameChanged(message);
        } else {
            // read the folder also after a failure: the name may have been used since the folder was read
            this.fetchFolderContent();
        }
    }

    private handleItemNameChanged = ({ success, folder, oldName, newName }: IpcMainProcToDispWin["file-browser-command-reply"]) => {
        if (success === false || newName === undefined || folder !== this._listedFolderPath) {
            return;
        }
        // A name with a path moves the item out of the current listing.
        const moved = getLeafName(joinFilePath(folder, newName)) !== newName;
        this.setFolderContent(moved ? this.getFolderContent().filter(item => item.name !== oldName)
            : this.getFolderContent().map(item => item.name === oldName ? { ...item, name: newName } : item));
        const selectedItem = this.getSelectedItem();
        if (selectedItem["name"] === oldName) {
            this.setSelectedItem({ ...selectedItem, name: newName });
            this.updateSelection();
        }
        this.forceUpdate({});
        // A list that was on its way before the rename can still have the old name.
        this.fetchFolderContent();
    }

    // -------------------- thumbnail ----------------

    private fetchThumbnail = (item: type_single_file_folder) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        if (displayWindowClient.getMainProcessMode() === "web" || !hasPreview(item) || this.waitForBookmark(item, false)) {
            return;
        }
        this._thumbnailFileName = this.getFullName(item);
        displayWindowClient.getIpcManager().sendFromRendererProcess("fetch-thumbnail", {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            tdlFileName: this._thumbnailFileName,
        });
    }

    updateThumbnail = (data: IpcMainProcToDispWin["fetch-thumbnail-reply"]) => {
        if (data["tdlFileName"] === this._thumbnailFileName) {
            this.setThumbnail(data["image"]);
        }
    }

    private clearThumbnail = () => {
        this._thumbnailFileName = "";
        this.setThumbnail(`${getBasePath()}/webpack/resources/webpages/blank.svg`);
    }

    // --------------------- getters and setters -------------------------

    getFolderPath = () => {
        return this._folderPath;
    }

    private setFolderPath = (newPath: string) => {
        this._folderPath = newPath;
        this.setFolderPathInput(newPath);
    }

    getFolderContent = () => {
        return this._folderContent;
    }

    setFolderContent = (newContent: type_folder_content) => {
        this._folderContent = newContent;
    }

    getSelectedItem = () => { return this._selectedItem };

    setSelectedItem = (newItem: type_single_file_folder) => { this._selectedItem = newItem };

    getItemNameBeingEdited = () => {
        return this._itemNameBeingEdited;
    }

    setItemNameBeingEdited = (state: boolean) => {
        this._itemNameBeingEdited = state;
    }

    getSortingMethod = () => {
        return this._sortingMethod;
    }

    setSortingMethod = (newMethod: type_sorting_method) => {
        this._sortingMethod = newMethod;
    }

    getModal = () => {
        return this._modal;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_FileBrowser_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultFileBrowserTdl.type);
        return structuredClone({
            ...defaultFileBrowserTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = FileBrowser.generateDefaultTdl;

    /** The TDL for a utility window. */
    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_FileBrowser_tdl => {
        const result = this.generateDefaultTdl();
        result["style"]["left"] = 0;
        result["style"]["top"] = 0;
        result["text"]["path"] = utilityOptions['path'];
        result["text"]["modal"] = utilityOptions['modal'];

        return result;
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new FileBrowserSidebar(this);
        }
    }
}
