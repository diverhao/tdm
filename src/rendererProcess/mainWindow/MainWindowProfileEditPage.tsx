import * as React from "react";
import { v4 as uuidv4 } from "uuid";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../common/GlobalVariables";

import { ElementProfileBlockNameInput } from "./MainWindowStyledComponents";
import { MainWindowProfilePropertyEditor } from "./MainWindowProfilePropertyEditor";
import { MainWindowClient, mainWindowState } from "../windows/MainWindow/MainWindowClient";
import { ElementDropDownMenu } from "../helperWidgets/SharedElements/DropDownMenu";
import { ElementRectangleButton } from "../helperWidgets/SharedElements/RectangleButton";
import { Log } from "../../common/Log";
import * as GlobalMethods from "../../common/GlobalMethods";
import { generateArchiveCategory_SNS, isCategoryDescription } from "../../common/ProfileCategoryGenerators";
import { mainWindowBackgroundStyle } from "../global/GlobalVariables";
import { getShownProfileName } from "./getShownProfileName";

/**
 * Represents the profile editor. This editor edits one profile.  <br>
 *
 * It creates a local copy of profile JSON object. This object is updated internally. The upper-level
 * profiles object is updated only when we try to save the changes.
 *
 * Structure of the profiles object: profiles -- profile -- category -- property -- item (for array or map value) <br>
 * 
 * each category is an object, it contains a "DESCRIPTION_${uuid}" field and various properties
 * 
 * each property is an object, it has a "DESCRIPTION" field, a "value" field, and an optional "choices" field
 * 
 * the "value" field is a string, a string array, or a [string, string] array. The function who uses the value should parse the
 * string or string array.
 * 
 */
export class MainWindowProfileEditPage {
    private _mainWindowClient: MainWindowClient;

    // the category name that is being selected, 
    // it is initialized as the first category name when we navigate to this page
    private _selectedCategoryName: string = "";

    // the profile name when this page is opened
    // used when we discard the changes
    private _origProfileName: string = "";

    // the profile name in the title of this page
    private _localProfileName: string = "";

    // the profile object that is being edited, it is a copy of the clicked profile
    // every time we return to the startup page, it should be reset to the below value
    private _localProfile: Record<string, any> = { undefined: "I am not defined yet" };

    // the text in the filter of the shown category, in lower case
    private _filter: string = "";

    // redraws the page, set when the page is shown
    forceUpdatePage: () => void = () => {};

    private readonly _propertyEditor = new MainWindowProfilePropertyEditor(this);

    constructor(mainWindowClient: MainWindowClient) {
        this._mainWindowClient = mainWindowClient;
    }

    // ------------------------- page -------------------------

    private _Element = ({ profileName }: { profileName: string }) => {
        const style = {
            position: "relative",
            // flex extends over the whole screen
            display: "flex",
            flexFlow: "column",
            fontFamily: defaultFontFamily,
            fontSize: defaultFontSize,
            fontStyle: defaultFontStyle,
            fontWeight: defaultFontWeight,
            height: "100%",
            overflow: "hidden",
            ...mainWindowBackgroundStyle
        } as React.CSSProperties;

        // save the original profile name, in case we want to discard the changes
        this.setOrigProfileName(profileName);
        // assign the local profile name
        const [localProfileName, setLocalProfileName] = React.useState(profileName);
        this._localProfileName = localProfileName;
        const [, updateState] = React.useState({});
        const forceUpdate = () => updateState({});
        this.forceUpdatePage = forceUpdate;

        /**
         * (1) make a local profile copy if it is not asssigned yet, this copy is a hard copy from the selected profile
         * 
         * (2) set the selected category name as the first category name
         * 
         * this block is invoked when we select to edit the profile from start page
         */
        if (this.getLocalProfile()["undefined"] === "I am not defined yet") {
            const profiles = this.getMainWindowClient().getProfiles();
            this.setLocalProfile(structuredClone(profiles[profileName]) as Record<string, any>);
            // select the first category
            const firstCategoryName = Object.keys(this.getLocalProfile())[0];
            if (firstCategoryName !== undefined) {
                this.setSelectedCategoryName(firstCategoryName);
            } else {
                this.setSelectedCategoryName("");
            }
        }

        return (
            <div
                style={style}
            >
                <this._ElementTitle profileName={profileName} localProfileName={localProfileName} setLocalProfileName={setLocalProfileName} />
                <this._ElementBody></this._ElementBody>
            </div>
        );
    };

    getElement = (profileName: string): React.JSX.Element => {
        return <this._Element profileName={profileName}></this._Element>;
    };

    /**
     * title area: the profile name and the control buttons for this page
     */
    private _ElementTitle = ({ profileName, localProfileName, setLocalProfileName }: {
        profileName: string;
        localProfileName: string;
        setLocalProfileName: React.Dispatch<React.SetStateAction<string>>;
    }) => {

        const style = {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px",
            borderBottom: "solid rgb(64,64,64) 1px",
        } as React.CSSProperties;

        const changeLocalProfileName = (event: React.ChangeEvent<HTMLInputElement>) => {
            event.preventDefault();
            setLocalProfileName(event.target.value);
        };

        return (
            <div
                style={style}
            >
                <div>
                    <ElementProfileBlockNameInput additionalStyle={{}} value={localProfileName} onChange={changeLocalProfileName}></ElementProfileBlockNameInput>
                </div>
                <this._ElementTitleControls profileName={profileName} localProfileName={localProfileName} />
            </div>
        )
    }

    private _ElementTitleControls = ({ localProfileName, profileName }: {
        localProfileName: string;
        profileName: string;
    }) => {

        const style = {
            display: "flex",
            justifyContent: "space-between",
            flexDirection: "row",
        } as React.CSSProperties;

        const doDeleteThisProfile = () => {
            const profiles = this.getMainWindowClient().getProfiles();
            delete profiles[this.getOrigProfileName()];
            this.getMainWindowClient().saveProfiles();
            this.returnToStartupPage();
        };

        const saveAndReturn = () => {
            if (this.getMainWindowClient().getIpcManager().isAnotherFileWaiting()) {
                // The other file takes the place of these profiles. If they cannot be saved, the user must still have
                // them, so the page stays until then, see returnWhenSaved().
                const editedProfiles = this.getEditedProfiles();
                if (editedProfiles !== undefined) {
                    this.getMainWindowClient().saveEditedProfiles(editedProfiles, localProfileName);
                }
                return;
            }
            // update profiles at MainWindowClient
            if (this.putLocalProfile(this.getMainWindowClient().getProfiles(), localProfileName)) {
                // send this._profiles back to main process which saves it to hard drive
                this.getMainWindowClient().saveProfiles();
                this.returnToStartupPage();
            }
        };

        const toDeleteThisProfile = () => {
            this.getMainWindowClient().getIpcManager().handleDialogShowMessageBox(undefined, {
                info: {
                    messageType: "warning",
                    humanReadableMessages: [`This action will permanently delete profile ${profileName}. It cannot be undone`, `Are you ABSOLUTELY sure to delete it?`],
                    rawMessages: [],
                    // both buttons close the message box
                    buttons: [
                        {
                            text: "Delete",
                            handleClick: doDeleteThisProfile,
                        },
                        {
                            text: "Do Not Delete",
                        }
                    ],
                }
            });
        }

        return (
            <div
                style={style}
            >
                <ElementRectangleButton marginRight={10} handleClick={this.returnToStartupPage}>Discard changes</ElementRectangleButton>
                <ElementRectangleButton marginRight={10} handleClick={saveAndReturn}>Save and return</ElementRectangleButton>
                <ElementRectangleButton
                    defaultBackgroundColor={"red"}
                    highlightBackgroundColor={"rgba(255,0,0,0.8)"}
                    handleClick={toDeleteThisProfile}>
                    Delete this profile
                </ElementRectangleButton>
            </div>

        )
    }

    private _ElementBody = () => {

        const style = {
            display: "inline-flex",
            flexDirection: "row",
            paddingTop: "12px",
            height: "100%",
            overflow: "hidden",
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                <this._ElementSidebar></this._ElementSidebar>
                <this._ElementCategory></this._ElementCategory>
            </div>
        )
    }

    // ------------------------- sidebar -------------------------

    private _ElementSidebar = () => {

        const style = {
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            maxWidth: "20%",
            minWidth: "20%",
            fontSize: "13px",
            boxSizing: "border-box",
            overflowX: "hidden",
            overflowY: "auto",
        } as React.CSSProperties;

        const selectCategory = (categoryName: string) => {
            this.setSelectedCategoryName(categoryName);
            this.forceUpdatePage();
        };

        return (
            <div
                style={style}
            >
                {/* category names on sidebar */}
                {Object.keys(this.getLocalProfile()).map((categoryName: string) => {
                    return (
                        <this._ElementSidebarCategory
                            key={categoryName}
                            categoryName={categoryName}
                            selectCategory={selectCategory}
                        >
                        </this._ElementSidebarCategory>
                    );
                })}
                <this._ElementSidebarControls selectCategory={selectCategory}></this._ElementSidebarControls>
            </div>
        )
    }

    _ElementSidebarCategory = ({ categoryName, selectCategory }: {
        categoryName: string;
        selectCategory: (categoryName: string) => void;
    }) => {
        const refCategory = React.useRef<HTMLDivElement>(null);
        return (
            <div
                ref={refCategory}
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    height: 30,
                    width: "100%",
                    alignItems: "center",
                    justifyContent: "space-between",
                    backgroundColor: categoryName === this.getSelectedCategoryName() ? "rgba(200, 200, 200, 0.3)" : "rgba(200, 200, 200, 0)",
                    borderLeft: `solid 2px ${categoryName === this.getSelectedCategoryName() ? "rgba(255, 0, 0, 1)" : "rgba(200, 200, 200, 0)"}`,
                }}
                onMouseEnter={() => {
                    if (refCategory.current !== null) {
                        refCategory.current.style["cursor"] = "pointer";
                        refCategory.current.style["backgroundColor"] = "rgba(200,200,200,0.3)";
                    }
                }}
                onMouseLeave={() => {
                    if (refCategory.current !== null) {
                        refCategory.current.style["cursor"] = "default";
                        if (categoryName !== this.getSelectedCategoryName()) {
                            refCategory.current.style["backgroundColor"] = "rgba(200,200,200,0)";
                        }
                    }
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        fontWeight: categoryName === this.getSelectedCategoryName() ? "bold" : "normal",
                        height: "100%",
                        width: "80%",
                        justifyContent: "flex-start",
                        alignItems: 'center',
                        paddingLeft: "12px",
                        boxSizing: "border-box",
                    }}
                    onClick={() => {
                        selectCategory(categoryName);
                    }}
                >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{categoryName}</span>
                </div>
            </div>
        )
    }

    private _ElementSidebarControls = ({ selectCategory }: {
        selectCategory: (categoryName: string) => void;
    }) => {

        const style = {
            display: "inline-flex",
            flexDirection: "row",
            height: 30,
            width: "100%",
            alignItems: "center",
            justifyContent: "space-between",
        } as React.CSSProperties;

        const generateEmptyCategory = (): Record<string, string> => {
            let result: Record<string, string> = {};
            result[`DESCRIPTION_${uuidv4()}`] = "Description of the category.";
            return result;
        };

        const addCategory = () => {
            let newName = "New Category";
            while (Object.keys(this.getLocalProfile()).includes(newName)) {
                newName = `${newName}-1`;
            }
            this.getLocalProfile()[newName] = structuredClone(generateEmptyCategory());
            selectCategory(newName);
            this.forceUpdatePage();
        };

        const addArchiveCategory_SNS = () => {
            const categoryJson = generateArchiveCategory_SNS() as Record<string, any>;
            const categoryName = Object.keys(categoryJson)[0];
            if (Object.keys(this.getLocalProfile()).includes(categoryName)) {
                Log.error("Archive category already exists");
                return;
            }
            this.getLocalProfile()[categoryName] = structuredClone(categoryJson[categoryName]);
            selectCategory(categoryName);
            this.forceUpdatePage();
        }

        const dropDownMenuCallbacks: Record<string, any> = {
            "Add Empty Category": () => { addCategory() },
        };

        if (this.getMainWindowClient().getSite() === "sns-office-engineer") {
            dropDownMenuCallbacks["Add Archive Category for SNS"] = () => { addArchiveCategory_SNS() };
        }

        return (
            <div
                style={style}
            >
                <div style={{
                    display: "inline-flex",
                    paddingLeft: 12,
                    width: "100%",
                }}>
                    <ElementDropDownMenu
                        callbacks={dropDownMenuCallbacks}
                    ></ElementDropDownMenu>
                </div>
            </div>
        )
    }

    // ------------------------- category -------------------------

    /**
     * display contents of the selected category
     */
    private _ElementCategory = () => {

        const style = {
            display: "flex",
            flexDirection: "column",
            width: "100%",
            paddingLeft: 10,
            paddingBottom: 30,
            borderLeft: "solid 1px rgb(190, 190, 190)",
            boxSizing: "border-box",
            overflow: "auto",
        } as React.CSSProperties;

        const selectedCategoryName = this.getSelectedCategoryName();
        const localProfile = this.getLocalProfile();
        const category = localProfile[selectedCategoryName];
        const [filterText, setFilterText] = React.useState("");

        if (category === undefined) {
            return (
                <div>
                    <h2>{`Category ${this.getSelectedCategoryName()} does not exist`}</h2>
                </div>
            );
        }

        // the "About" category has no filter input
        const skipFilter = selectedCategoryName === "About";
        this._filter = skipFilter ? "" : filterText.trim().toLowerCase();

        return (
            <div
                style={style}
            >
                {/* category title */}
                <this._ElementCategoryTitle></this._ElementCategoryTitle>

                {/* Filter */}
                <this._ElementCategoryFilter
                    skipFilter={skipFilter}
                    filterText={filterText}
                    setFilterText={setFilterText}
                ></this._ElementCategoryFilter>

                {/* category content: each property */}
                {Object.keys(category).map((propertyName: string, index: number) => {
                    if (!this.isPropertyShown(category, propertyName)) {
                        return null;
                    }

                    const property = category[propertyName];
                    const propertyValue = property["value"];
                    const propertyType = property["type"];

                    // the names can have any characters, and an element with the key of another property would keep its texts
                    const key = JSON.stringify([selectedCategoryName, propertyName, index]);

                    if (Array.isArray(propertyValue) && propertyType === undefined) {
                        return (
                            <this._propertyEditor._ElementArrayProperty
                                key={key}
                                propertyName={propertyName}
                                category={category}
                            ></this._propertyEditor._ElementArrayProperty>
                        );
                    } else if (Array.isArray(propertyValue) && propertyType === "[string,string][]") {
                        return (
                            <this._propertyEditor._ElementMapProperty
                                key={key}
                                propertyName={propertyName}
                                category={category}
                            ></this._propertyEditor._ElementMapProperty>
                        );
                    } else if (Array.isArray(property["choices"]) && property["choices"].every(choice => typeof choice === "string")) {
                        return (
                            <this._propertyEditor._ElementChoiceProperty
                                key={key}
                                propertyName={propertyName}
                                category={category}
                            >
                            </this._propertyEditor._ElementChoiceProperty>
                        )
                    } else {
                        return (
                            <this._propertyEditor._ElementPrimitiveProperty
                                key={key}
                                propertyName={propertyName}
                                category={category}
                            ></this._propertyEditor._ElementPrimitiveProperty>
                        );
                    }
                })}
            </div>
        );
    };

    private _ElementCategoryFilter = ({ skipFilter, filterText, setFilterText }: {
        skipFilter: boolean;
        filterText: string;
        setFilterText: React.Dispatch<React.SetStateAction<string>>;
    }) => {
        const style = {
            display: "inline-flex",
            paddingLeft: 7,
            paddingRight: 7,
            paddingTop: 5,
            paddingBottom: 5,
        } as React.CSSProperties;

        const inputStyle = {
            fontSize: 13,
            paddingLeft: 2,
            paddingRight: 2,
            paddingTop: 1,
            paddingBottom: 1,
            margin: 0,
            outline: "none",
            border: "1px solid rgb(190, 190, 190)",
            width: "40%",
            marginBottom: 3,
        } as React.CSSProperties;

        if (skipFilter) {
            return null;
        }

        return (
            <div style={style}>
                <input style={inputStyle}
                    value={filterText}
                    placeholder={"Filter properties"}
                    spellCheck={false}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        setFilterText(event.target.value);
                    }}
                >
                </input>
            </div>
        )
    }

    private _ElementCategoryTitle = () => {

        const style = {
            display: "flex",
            flexDirection: "column",
            marginBottom: 7,
        } as React.CSSProperties;

        const styleDiv = {
            display: "flex",
            width: "100%",
            justifyContent: "space-between",
        } as React.CSSProperties;

        const [isEditing, setIsEditing] = React.useState(false);
        const [categoryName, setCategoryName] = React.useState(this.getSelectedCategoryName());
        const [categoryDescription, setCategoryDescription] = React.useState(this.getSelectedCategoryDescription());

        // another category may have been selected
        React.useEffect(() => {
            setCategoryName(this.getSelectedCategoryName());
            setCategoryDescription(this.getSelectedCategoryDescription());
        }, [this.getSelectedCategoryName(), this.getSelectedCategoryDescription()]);

        return (
            <div
                style={style}
            >
                <div
                    style={styleDiv}
                >
                    <this._ElementCategoryTitleName
                        categoryName={categoryName}
                        setCategoryName={setCategoryName}
                        isEditing={isEditing}
                    />

                    <this._ElementCategoryTitleControl
                        isEditing={isEditing}
                        setCategoryName={setCategoryName}
                        setCategoryDescription={setCategoryDescription}
                        setIsEditing={setIsEditing}
                        categoryName={categoryName}
                        categoryDescription={categoryDescription}
                    />
                </div>
                <this._ElementCategoryTitleDescription
                    categoryDescription={categoryDescription}
                    setCategoryDescription={setCategoryDescription}
                    isEditing={isEditing}
                />
            </div>
        );
    };

    private _ElementCategoryTitleName = ({ categoryName, setCategoryName, isEditing }: {
        categoryName: string;
        setCategoryName: React.Dispatch<React.SetStateAction<string>>;
        isEditing: boolean;
    }) => {

        const inputStyle = {
            fontSize: 25,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 4,
            paddingBottom: 4,
            margin: 0,
            outline: "none",
            border: "1px solid rgb(190, 190, 190)",
            width: "70%",
            marginBottom: 3,
        } as React.CSSProperties;

        const divStyle = {
            fontSize: 25,
            paddingLeft: 7,
            paddingRight: 7,
            paddingTop: 5,
            paddingBottom: 5,
            marginBottom: 3,
        } as React.CSSProperties;

        return (
            isEditing === true ?
                <input
                    style={inputStyle}
                    value={categoryName}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        event.preventDefault();
                        setCategoryName(event.target.value);
                    }}
                ></input>
                :
                <div
                    style={divStyle}
                >
                    {categoryName}
                </div>
        )
    }

    /**
     * When the title is being edited, the 2 buttons "OK" and "Cancel" are displayed;
     * 
     * when the title is not being edited, we show the dropdown menu to edit or delete the category and to add properties
     */
    private _ElementCategoryTitleControl = ({ isEditing, setCategoryName, setCategoryDescription, setIsEditing, categoryName, categoryDescription }: {
        isEditing: boolean;
        setCategoryName: React.Dispatch<React.SetStateAction<string>>;
        setCategoryDescription: React.Dispatch<React.SetStateAction<string>>;
        setIsEditing: React.Dispatch<React.SetStateAction<boolean>>;
        categoryName: string;
        categoryDescription: string;
    }) => {

        const style = {
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
        } as React.CSSProperties;

        const addPrimitive = () => {
            let name = "new-primitive";
            const category = this.getLocalProfile()[this.getSelectedCategoryName()];
            while (category[name] !== undefined) {
                name = `${name}-1`;
            }
            const value = "new-value";
            category[name] = { DESCRIPTION: `This is a scalar property.`, value: value };
            this.forceUpdatePage();
        };

        const addChoices = () => {
            let name = "new-choices";
            const category = this.getLocalProfile()[this.getSelectedCategoryName()];
            while (category[name] !== undefined) {
                name = `${name}-1`;
            }
            const value = "new-choice-1";
            const choices = ["new-choice-1", "new-choice-2"]
            category[name] = { DESCRIPTION: `This is a choice menu.`, value: value, choices: choices };
            this.forceUpdatePage();
        };

        const addMap = () => {
            let name = "new-map";
            const category = this.getLocalProfile()[this.getSelectedCategoryName()];
            while (category[name] !== undefined) {
                name = `${name}-1`;
            }
            const value = [["key-1", "value-1"], ["key-2", "value-2"]];
            const type = "[string,string][]";
            category[name] = { DESCRIPTION: `This is a map property. Left column is the name, right column is the value.`, value: value, type: type };
            this.forceUpdatePage();
        };

        const addArray = () => {
            let name = "new-array";
            const category = this.getLocalProfile()[this.getSelectedCategoryName()];
            while (category[name] !== undefined) {
                name = `${name}-1`;
            }
            const value = ["new-value-0", "new-value-1"];
            category[name] = { DESCRIPTION: `This is an array property.`, value: value };
            this.forceUpdatePage();
        };

        const deleteCategory = () => {
            const localProfile = this.getLocalProfile();
            const index = Object.keys(localProfile).indexOf(this.getSelectedCategoryName());
            if (index === -1) {
                Log.error("Error updating category title");
                return;
            }
            delete localProfile[this.getSelectedCategoryName()];

            // select the next category, or the previous one if it was the last
            const categoryNames = Object.keys(localProfile);
            this.setSelectedCategoryName(categoryNames[index] ?? categoryNames[index - 1] ?? "");
            this.forceUpdatePage();
        };

        const renameCategoryAndUpdateDescription = () => {
            // check duplicate
            const categoryNames = Object.keys(this.getLocalProfile());
            const categoryIndex = categoryNames.indexOf(this.getSelectedCategoryName());
            categoryNames.splice(categoryIndex, 1);
            if (categoryNames.includes(categoryName)) {
                this.showErrorMessage(`${categoryName} conflicts with an existing category name.`);
                return;
            }

            this.renameObjProperty(this.getSelectedCategoryName(), categoryName, this.getLocalProfile());
            setIsEditing(false);
            this.setSelectedCategoryName(categoryName);
            this.setSelectedCategoryDescription(categoryDescription);
            this.forceUpdatePage();
        };

        return (
            isEditing ?
                <div
                    style={style}
                >
                    <ElementRectangleButton
                        marginRight={12}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={renameCategoryAndUpdateDescription}
                    >
                        OK
                    </ElementRectangleButton>
                    <ElementRectangleButton
                        marginRight={5}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={() => {
                            setCategoryName(this.getSelectedCategoryName());
                            setCategoryDescription(this.getSelectedCategoryDescription());
                            setIsEditing(false);
                        }}
                    >
                        Cancel
                    </ElementRectangleButton>
                </div>
                :
                <ElementDropDownMenu
                    callbacks={{
                        "Edit category title": () => { setIsEditing(true) },
                        "Delete category": deleteCategory,
                        "Add primitive type data": addPrimitive,
                        "Add array type data": addArray,
                        "Add choices type data": addChoices,
                        "Add map type data": addMap
                    }}
                ></ElementDropDownMenu>
        )
    }

    private _ElementCategoryTitleDescription = ({ categoryDescription, setCategoryDescription, isEditing }: {
        categoryDescription: string;
        setCategoryDescription: React.Dispatch<React.SetStateAction<string>>;
        isEditing: boolean;
    }) => {

        const styleDiv = {
            color: "rgb(180, 180, 180)",
            fontSize: 13,
            width: "70%",
            whiteSpace: "pre-line",
            borderWidth: 1,
            borderStyle: "solid",
            borderColor: "rgba(0,0,0,0)",
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 3,
            paddingBottom: 3,
            margin: 0,
        } as React.CSSProperties;

        const styleInput = {
            fontSize: 13,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 3,
            paddingBottom: 3,
            margin: 0,
            outline: "none",
            border: "1px solid rgb(190, 190, 190)",
            width: "70%",
            minHeight: 80,
            resize: "vertical",
            fontFamily: "inherit",
        } as React.CSSProperties;

        return (
            isEditing ?
                <textarea
                    style={styleInput}
                    value={categoryDescription}
                    onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => {
                        event.preventDefault();
                        setCategoryDescription(event.target.value);
                    }}
                ></textarea>
                :
                <div
                    style={styleDiv}
                >
                    {this.getSelectedCategoryDescription()} &nbsp;
                </div>
        )
    }

    // ------------------------- profile that is being edited -------------------------

    /**
     * The description of the category is shown in its title. Entries that are not properties are not shown, and neither are
     * those that the filter does not find.
     */
    isPropertyShown = (category: Record<string, any>, propertyName: string): boolean => {
        if (isCategoryDescription(propertyName)) {
            return false;
        }
        const property = category[propertyName];
        return typeof property?.["DESCRIPTION"] === "string"
            && (typeof property["value"] === "string" || Array.isArray(property["value"]))
            && (propertyName.toLowerCase().includes(this._filter) || property["DESCRIPTION"].toLowerCase().includes(this._filter));
    };

    /**
     * Rename a property and keep its position. The caller makes sure that the new name is not used yet.
     */
    renameObjProperty = (oldName: string, newName: string, obj: Record<string, any>) => {
        const keys = Object.keys(obj);
        const index = keys.indexOf(oldName);
        if (index === -1) {
            return;
        }
        const value = obj[oldName];
        delete obj[oldName];
        GlobalMethods.insertToObjectAtIndex(obj, index, newName, value);
    };

    showErrorMessage = (message: string) => {
        this.getMainWindowClient().getIpcManager().handleDialogShowMessageBox(undefined, {
            info: {
                messageType: "error",
                humanReadableMessages: [message],
                rawMessages: [],
            }
        });
    };

    /**
     * Replace the profile that is being edited by its edited copy.
     *
     * @param profiles all profiles, they are changed
     * @returns false if the new name cannot be used, then there is an error message and nothing is changed
     */
    private putLocalProfile = (profiles: Record<string, any>, localProfileName: string): boolean => {
        const origProfileName = this.getOrigProfileName();
        if (origProfileName !== localProfileName) {
            // no name means that no profile is selected, and the block "+" creates a new profile
            if (localProfileName.trim() === "" || localProfileName === "+") {
                this.showErrorMessage('A profile cannot have an empty name or the name "+".');
                return false;
            }
            // JavaScript lists such a name before all others, so the profile would lose its place on the start page
            if (/^\d+$/.test(localProfileName)) {
                this.showErrorMessage("A profile name cannot be only a number.");
                return false;
            }
            const otherNames = Object.keys(profiles).filter(name => name !== origProfileName);
            if (otherNames.some(name => getShownProfileName(name) === getShownProfileName(localProfileName))) {
                this.showErrorMessage(`New profile name ${localProfileName} conflicts with an existing profile name.`);
                return false;
            }
            this.renameObjProperty(origProfileName, localProfileName, profiles);
        }
        profiles[localProfileName] = structuredClone(this.getLocalProfile());
        return true;
    };

    /** Whether the edited profile or its name is not the saved one. */
    isModified = (): boolean => {
        const origProfileName = this.getOrigProfileName();
        return this._localProfileName !== origProfileName
            || JSON.stringify(this.getLocalProfile()) !== JSON.stringify(this.getMainWindowClient().getProfiles()[origProfileName]);
    };

    /**
     * All profiles with the changes of this page. The editor stays as it is.
     *
     * @returns undefined if the new name cannot be used, then there is an error message
     */
    getEditedProfiles = (): Record<string, any> | undefined => {
        const profiles = { ...this.getMainWindowClient().getProfiles() };
        return this.putLocalProfile(profiles, this._localProfileName) ? profiles : undefined;
    };

    /**
     * Leave the editor. The changes that are not saved yet are lost.
     */
    private returnToStartupPage = () => {
        this.getMainWindowClient().setState(mainWindowState.start);
        this.getMainWindowClient().forceUpdate({});
        this.resetLocalProfile();
        this.getMainWindowClient().getIpcManager().showWaitingProfiles();
    };

    /** Leave the editor, unless the user went on editing while the profiles were saved. */
    returnWhenSaved = () => {
        if (this.getMainWindowClient().getState() === mainWindowState.edit && !this.isModified()) {
            this.returnToStartupPage();
        }
    };

    resetLocalProfile = () => {
        this.setLocalProfile({ undefined: "I am not defined yet" });
    }

    // ------------------------- getters and setters -------------------------

    getMainWindowClient = () => {
        return this._mainWindowClient;
    };

    getLocalProfile = () => {
        return this._localProfile;
    };

    setLocalProfile = (newLocalProfile: Record<string, any>) => {
        this._localProfile = newLocalProfile;
    };

    getLocalProfileName = () => {
        return this._localProfileName;
    };

    getOrigProfileName = () => {
        return this._origProfileName;
    };

    setOrigProfileName = (newName: string) => {
        this._origProfileName = newName;
    }

    getSelectedCategoryName = () => {
        return this._selectedCategoryName;
    };

    setSelectedCategoryName = (newCategoryName: string) => {
        this._selectedCategoryName = newCategoryName;
    };

    getSelectedCategoryDescription = () => {
        const selectedCategoryName = this.getSelectedCategoryName();
        const selectedCategoryContents = this.getLocalProfile()[selectedCategoryName];
        if (selectedCategoryContents === undefined) {
            return "";
        }
        for (let itemName of Object.keys(selectedCategoryContents)) {
            if (isCategoryDescription(itemName)) {
                return selectedCategoryContents[itemName];
            }
        }
        return "";
    };

    setSelectedCategoryDescription = (newDescription: string) => {
        const selectedCategoryName = this.getSelectedCategoryName();
        const selectedCategoryContents = this.getLocalProfile()[selectedCategoryName];
        if (selectedCategoryContents === undefined) {
            return;
        }
        for (let itemName of Object.keys(selectedCategoryContents)) {
            if (isCategoryDescription(itemName)) {
                selectedCategoryContents[itemName] = newDescription;
                return;
            }
        }
    };
}
