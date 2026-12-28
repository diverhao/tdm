import * as React from "react";
import { defaultFontFamily } from "../../common/GlobalVariables";
import { ElementArrayPropertyItem, ElementArrayPropertyItemRight } from "./MainWindowStyledComponents";
import type { MainWindowProfileEditPage } from "./MainWindowProfileEditPage";
import { ElementDropDownMenu } from "../helperWidgets/SharedElements/DropDownMenu";
import { ElementRectangleButton } from "../helperWidgets/SharedElements/RectangleButton";
import { isCategoryDescription } from "../../common/ProfileCategoryGenerators";
import { getBasePath } from "../global/GlobalVariables";
import { moveShownProperty } from "./moveShownProperty";

/**
 * Shows and edits the properties of the selected category on the {@link MainWindowProfileEditPage}. <br>
 *
 * There are 4 kinds of properties: primitive, choice, array and map. The `category` that is given to the elements
 * is a part of the profile that is being edited, they write directly into it.
 */
export class MainWindowProfilePropertyEditor {
    private readonly _page: MainWindowProfileEditPage;

    // category name, property name and index of the array item that was just added, the item starts in editing mode
    private newArrayPropertyItemAddress: (string | number)[] = [];

    constructor(page: MainWindowProfileEditPage) {
        this._page = page;
    }

    // ------------------------- title and description -------------------------

    private _ElementPropertyTitle = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        const [isEditing, setIsEditing] = React.useState(false);
        const [localPropertyName, setLocalPropertyName] = React.useState(propertyName);
        const [localPropertyDescription, setLocalPropertyDescription] = React.useState(category[propertyName]["DESCRIPTION"]);
        // if this property is an environment property 
        const envOs = this._page.getMainWindowClient().getEnvOs();
        const envDefault = this._page.getMainWindowClient().getEnvDefault();
        const envOsValue = envOs[propertyName];
        const envDefaultValue = envDefault[propertyName];
        return (
            <div
                style={{
                    display: "flex",
                    flexDirection: "column",
                }}
            >
                <div
                    style={{
                        display: "flex",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                    }}
                >
                    <this._ElementPropertyTitleName
                        isEditing={isEditing}
                        localPropertyName={localPropertyName}
                        setLocalPropertyName={setLocalPropertyName}
                    />
                    <this._ElementPropertyTitleControl
                        isEditing={isEditing}
                        category={category}
                        propertyName={propertyName}
                        localPropertyName={localPropertyName}
                        setLocalPropertyName={setLocalPropertyName}
                        localPropertyDescription={localPropertyDescription}
                        setLocalPropertyDescription={setLocalPropertyDescription}
                        setIsEditing={setIsEditing}
                    />
                </div>
                <this._ElementPropertyDescription
                    isEditing={isEditing}
                    envOsValue={envOsValue}
                    envDefaultValue={envDefaultValue}
                    localPropertyDescription={localPropertyDescription}
                    setLocalPropertyDescription={setLocalPropertyDescription}
                />
            </div>
        )
    };

    private _ElementPropertyTitleName = ({ isEditing, localPropertyName, setLocalPropertyName }: {
        isEditing: boolean;
        localPropertyName: string;
        setLocalPropertyName: React.Dispatch<React.SetStateAction<string>>;
    }) => {
        return (
            isEditing ?
                <input
                    style={{
                        fontSize: 13,
                        margin: 0,
                        outline: "none",
                        border: "solid 1px rgb(190, 190, 190)",
                        width: "70%",
                        fontWeight: "bold",
                        paddingLeft: 6,
                        paddingRight: 6,
                        paddingTop: 3,
                        paddingBottom: 3,
                    }}
                    value={localPropertyName}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        event.preventDefault();
                        setLocalPropertyName(event.target.value);
                    }}
                ></input>
                :
                <div
                    style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 13,
                        fontWeight: "bold",
                        paddingTop: 4,
                        paddingBottom: 4,
                        paddingLeft: 7,
                        paddingRight: 7,
                    }}
                >
                    {localPropertyName}
                </div>
        )
    }

    private _ElementPropertyTitleControl = ({ isEditing, category, propertyName, localPropertyName, setLocalPropertyName, localPropertyDescription, setLocalPropertyDescription, setIsEditing }: {
        isEditing: boolean;
        category: Record<string, any>;
        propertyName: string;
        localPropertyName: string;
        setLocalPropertyName: React.Dispatch<React.SetStateAction<string>>;
        localPropertyDescription: string;
        setLocalPropertyDescription: React.Dispatch<React.SetStateAction<string>>;
        setIsEditing: React.Dispatch<React.SetStateAction<boolean>>;
    }) => {

        const deleteProperty = () => {
            delete category[propertyName];
            this._page.forceUpdatePage();
        };

        const renamePropertyAndUpdateDescription = () => {
            // check duplicate
            const propertyNames = Object.keys(category);
            const propertyIndex = propertyNames.indexOf(propertyName);
            propertyNames.splice(propertyIndex, 1);
            if (propertyNames.includes(localPropertyName)) {
                this._page.showErrorMessage(`${localPropertyName} conflicts with an existing property name.`);
                return;
            }
            if (isCategoryDescription(localPropertyName)) {
                // TDM would refuse the whole file the next time
                this._page.showErrorMessage(`${localPropertyName} conflicts with the name of a category description.`);
                return;
            }

            // update description
            category[propertyName]["DESCRIPTION"] = localPropertyDescription;
            this._page.renameObjProperty(propertyName, localPropertyName, category);
            setIsEditing(false);
            this._page.forceUpdatePage();
        };

        const moveProperty = (direction: -1 | 1) => {
            if (moveShownProperty(category, propertyName, direction, name => this._page.isPropertyShown(category, name))) {
                this._page.forceUpdatePage();
            }
        };

        return (
            isEditing ?
                <div
                    style={{
                        display: "flex",
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                    }}
                >
                    <ElementRectangleButton
                        marginRight={12}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={() => {
                            renamePropertyAndUpdateDescription();
                        }}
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
                            setLocalPropertyName(propertyName);
                            setLocalPropertyDescription(category[propertyName]["DESCRIPTION"]);
                            setIsEditing(false);
                        }}
                    >
                        Cancel
                    </ElementRectangleButton>
                </div>
                :
                <ElementDropDownMenu
                    callbacks={{
                        "Edit property title": () => setIsEditing(true),
                        "Delete property": deleteProperty,
                        "Move up": () => moveProperty(-1),
                        "Move down": () => moveProperty(1),
                    }}
                ></ElementDropDownMenu>
        )
    }

    private _ElementPropertyDescription = ({ isEditing, localPropertyDescription, setLocalPropertyDescription, envOsValue, envDefaultValue }: {
        isEditing: boolean;
        localPropertyDescription: string;
        setLocalPropertyDescription: React.Dispatch<React.SetStateAction<string>>;
        envOsValue: string | undefined;
        envDefaultValue: string | undefined;
    }) => {
        return (
            isEditing ?
                <div
                    style={{
                        display: "flex",
                        alignItems: "flex-start",
                        flexDirection: "column",
                        color: "rgb(180, 180, 180)",
                        fontSize: 13,
                        width: "70%",
                        margin: 0,
                        marginTop: 2,
                        paddingTop: 4,
                        paddingBottom: 4,
                        paddingLeft: 7,
                        paddingRight: 7,

                    }}
                >
                    <input
                        style={{
                            fontSize: 13,
                            margin: 0,
                            outline: "none",
                            border: "solid 1px rgb(190, 190, 190)",
                            width: "100%",
                            marginBottom: 2,
                            paddingLeft: 6,
                            paddingRight: 6,
                            paddingTop: 3,
                            paddingBottom: 3,
                        }}
                        value={localPropertyDescription}
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                            event.preventDefault();
                            setLocalPropertyDescription(event.target.value);
                        }}
                    ></input>
                    <this._ElementPropertyDefaultOsValues envDefaultValue={envDefaultValue} envOsValue={envOsValue}></this._ElementPropertyDefaultOsValues>
                </div>
                :
                <div
                    style={{
                        display: "flex",
                        alignItems: "flex-start",
                        flexDirection: "column",
                        color: "rgb(180, 180, 180)",
                        fontSize: 13,
                        width: "70%",
                        margin: 0,
                        marginTop: 2,
                        paddingTop: 4,
                        paddingBottom: 4,
                        paddingLeft: 7,
                        paddingRight: 7,
                    }}
                >
                    <div style={{
                        margin: 0,
                        marginBottom: 2,
                        borderWidth: 1,
                        borderStyle: "solid",
                        borderColor: "rgba(0,0,0,0)",
                        paddingTop: 3,
                        paddingBottom: 3,
                        paddingLeft: 6,
                        paddingRight: 6,
                    }}>
                        {localPropertyDescription} &nbsp;
                    </div>
                    <this._ElementPropertyDefaultOsValues envDefaultValue={envDefaultValue} envOsValue={envOsValue}></this._ElementPropertyDefaultOsValues>
                </div>
        )
    }

    private _ElementPropertyDefaultOsValues = ({ envDefaultValue, envOsValue }: {
        envDefaultValue: string | undefined;
        envOsValue: string | undefined;
    }) => {
        return (
            envDefaultValue === undefined ? null :
                <table style={{
                    color: "rgb(51, 65, 85, 1)",
                    fontSize: 13,
                    width: "100%",
                    backgroundColor: "rgba(238, 243, 248, 0)",
                    paddingLeft: 6,
                    paddingRight: 6,
                    borderLeft: "4px solid rgba(109, 135, 165, 1)",
                }}>
                    <colgroup>
                        <col style={{ width: "30%" }} />
                        <col style={{ width: "70%" }} />
                    </colgroup>
                    <tbody>
                        <tr>
                            <td>
                                Default:
                            </td>
                            <td>
                                {`${envDefaultValue}`}
                            </td>
                        </tr>
                        <tr>
                            <td>
                                Operating system:
                            </td>
                            <td>
                                {envOsValue === undefined ? "DO NOT SET" : `${envOsValue}`}
                            </td>
                        </tr>
                    </tbody>
                </table>
        )
    }

    // ------------------------- property -------------------------

    /**
     * The box around one property, it starts with the title of the property
     */
    private _ElementPropertyFrame = ({ propertyName, category, children }: {
        propertyName: string;
        category: Record<string, any>;
        children: React.ReactNode;
    }) => {
        const refElement = React.useRef<HTMLDivElement>(null);
        return (
            <div
                ref={refElement}
                style={{
                    paddingTop: 8,
                    paddingBottom: 11,
                    paddingLeft: 13,
                    paddingRight: 13,
                    marginRight: 5,
                    marginBottom: 5,
                    border: "1px solid rgba(200, 200, 200, 1)",
                    borderRadius: 5,
                }}
                onMouseEnter={() => {
                    if (refElement.current !== null) {
                        refElement.current.style["backgroundColor"] = "rgb(248, 248, 248, 1)";
                    }
                }}
                onMouseLeave={() => {
                    if (refElement.current !== null) {
                        refElement.current.style["backgroundColor"] = "rgb(248, 248, 248, 0)";
                    }
                }}
            >
                <this._ElementPropertyTitle propertyName={propertyName} category={category}></this._ElementPropertyTitle>
                {children}
            </div>
        );
    };

    _ElementPrimitiveProperty = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        return (
            <this._ElementPropertyFrame propertyName={propertyName} category={category}>
                <this._ElementPrimitivePropertyValue propertyName={propertyName} category={category}></this._ElementPrimitivePropertyValue>
            </this._ElementPropertyFrame>
        );
    };

    _ElementChoiceProperty = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        const [isEditing, setIsEditing] = React.useState(false);

        return (
            <this._ElementPropertyFrame propertyName={propertyName} category={category}>
                <this._ElementChoicePropertyValue propertyName={propertyName} category={category} isEditing={isEditing}></this._ElementChoicePropertyValue>
                <this._ElementChoicePropertyControls category={category} propertyName={propertyName} isEditing={isEditing} setIsEditing={setIsEditing} />
            </this._ElementPropertyFrame>
        );
    };

    _ElementArrayProperty = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        return (
            <this._ElementPropertyFrame propertyName={propertyName} category={category}>
                <this._ElementArrayPropertyValue propertyName={propertyName} category={category}></this._ElementArrayPropertyValue>
            </this._ElementPropertyFrame>
        );
    };

    _ElementMapProperty = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        return (
            <this._ElementPropertyFrame propertyName={propertyName} category={category}>
                <this._ElementMapPropertyValue propertyName={propertyName} category={category}></this._ElementMapPropertyValue>
            </this._ElementPropertyFrame>
        );
    };

    // ------------------------- value of a primitive or choice property -------------------------

    private _ElementPrimitivePropertyValue = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        const [localPropertyValue, setLocalPropertyValue] = React.useState(category[propertyName]["value"]);

        return (
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    marginTop: 6,
                    marginLeft: 7,
                }}
            >
                <form
                    style={{
                        margin: 0,
                    }}
                    onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                        event.preventDefault();
                        category[propertyName]["value"] = localPropertyValue;
                    }}
                >
                    <input
                        style={{
                            border: "1px solid rgb(190, 190, 190)",
                            outline: "none",
                            paddingLeft: "6px",
                            paddingRight: "6px",
                            paddingTop: 3,
                            paddingBottom: 3,
                            margin: 0,
                            fontSize: "13px",
                        }}
                        value={localPropertyValue}
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                            event.preventDefault();
                            setLocalPropertyValue(event.target.value);
                        }}
                        onBlur={(event: React.FocusEvent<HTMLInputElement>) => {
                            event.preventDefault();
                            setLocalPropertyValue(category[propertyName]["value"]);
                        }}
                    ></input>{" "}
                </form>
            </div>
        );
    };

    private _ElementChoicePropertyValue = ({ propertyName, category, isEditing }: {
        propertyName: string;
        category: Record<string, any>;
        isEditing: boolean;
    }) => {
        const property = category[propertyName];
        const choices: string[] = property["choices"];
        // the value and the choices are shown as they are in the profile
        const [, redraw] = React.useState({});
        // While a choice is typed, it can have the same text as another one for a moment. So the position of
        // the selected choice is remembered, and it is searched again only when it does not fit any more.
        const selectedIndex = React.useRef(-1);
        const getSelectedIndex = () => {
            if (choices[selectedIndex.current] !== property["value"]) {
                selectedIndex.current = choices.indexOf(property["value"]);
            }
            return selectedIndex.current;
        };

        const renameChoice = (index: number, newChoice: string) => {
            const isSelected = index === getSelectedIndex();
            choices[index] = newChoice;
            if (isSelected) {
                property["value"] = newChoice;
            }
            redraw({});
        };

        const deleteChoice = (index: number) => {
            const oldSelectedIndex = getSelectedIndex();
            choices.splice(index, 1);
            if (index === oldSelectedIndex) {
                property["value"] = choices[0] ?? "";
                selectedIndex.current = 0;
            } else if (index < oldSelectedIndex) {
                selectedIndex.current--;
            }
            redraw({});
        };

        const styleDropDownMenu = {
            display: "flex",
            alignItems: "center",
            marginTop: 6,
            marginLeft: 7,
        } as React.CSSProperties;

        const styleChoices = {
            display: "flex",
            alignItems: "flex-start",
            marginTop: 6,
            marginLeft: 7,
            flexDirection: "column"
        } as React.CSSProperties;

        return (
            isEditing ?
                <div style={styleChoices}>
                    {choices.map((choice: string, index: number) => {
                        return (
                            <this._ElementChoicePropertyChoicesItem
                                key={index}
                                choice={choice}
                                onChange={(newChoice: string) => renameChoice(index, newChoice)}
                                onDelete={() => deleteChoice(index)}
                            >
                            </this._ElementChoicePropertyChoicesItem>
                        )
                    })}
                </div>
                :
                <div
                    style={styleDropDownMenu}
                >
                    <select
                        value={property["value"]}
                        onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                            event.preventDefault();
                            property["value"] = event.target.value;
                            redraw({});
                        }}
                    >
                        {choices.map((choice: string, index: number) => {
                            return <option key={index} value={choice}>{choice}</option>;
                        })}
                        {/* otherwise the first choice would look like the value */}
                        {choices.includes(property["value"]) ? null : <option value={property["value"]}>{property["value"]}</option>}
                    </select>
                </div>
        )
    }

    private _ElementChoicePropertyChoicesItem = ({ choice, onChange, onDelete }: {
        choice: string;
        onChange: (newChoice: string) => void;
        onDelete: () => void;
    }) => {
        const [showControl, setShowControl] = React.useState(false);
        const elementRef = React.useRef<HTMLDivElement>(null);

        const style = {
            display: "flex",
            flexDirection: "row",
            boxSizing: "border-box",
            justifyContent: "space-between",
            alignItems: "center",
            width: "100%",
            marginBottom: 2,

        } as React.CSSProperties;

        const styleInput = {
            backgroundColor: "rgba(0,0,0,0)",
            width: "30%",
            border: "solid 1px rgb(190, 190, 190)",
            paddingLeft: "6px",
            outline: "none",
            fontSize: "13px",
            background: "white",
        } as React.CSSProperties;

        return (
            <div style={style}
                ref={elementRef}
                onMouseEnter={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["backgroundColor"] = "rgba(239, 239, 239, 1)";
                    }
                    setShowControl(true);
                }}
                onMouseLeave={() => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["backgroundColor"] = "rgba(239, 239, 239, 0)";
                    }
                    setShowControl(false);
                }}
            >
                <input
                    style={styleInput}
                    value={choice}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        onChange(event.target.value);
                    }}
                >
                </input>

                <ElementArrayPropertyItemRight
                    additionalStyle={{
                        display: showControl === true ? "inline-flex" : "none",
                        height: 19.5,
                    }}
                    onClick={onDelete}
                >
                    <img
                        style={{
                            height: "10px",
                        }}
                        src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                    ></img>
                </ElementArrayPropertyItemRight>

            </div>
        )
    }

    private _ElementChoicePropertyControls = ({ category, propertyName, isEditing, setIsEditing }: {
        category: Record<string, any>;
        propertyName: string;
        isEditing: boolean;
        setIsEditing: React.Dispatch<React.SetStateAction<boolean>>;
    }) => {
        const addChoice = () => {
            const choices = category[propertyName]["choices"];
            let newChoiceName = "new-choice";
            while (choices.includes(newChoiceName)) {
                newChoiceName = `${newChoiceName}-1`;
            }
            choices.push(newChoiceName);
            if (choices.length === 1) {
                // the menu shows its only choice as the selected one
                category[propertyName]["value"] = newChoiceName;
            }
            this._page.forceUpdatePage();
        }

        const style = {
            display: "flex",
            alignItems: "center",
            marginTop: 6,
            marginLeft: 7,
        } as React.CSSProperties;

        return (
            isEditing ?
                <div style={style}>
                    <ElementRectangleButton
                        marginRight={10}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={() => { addChoice() }}
                    >
                        Add choice
                    </ElementRectangleButton>
                    <ElementRectangleButton
                        marginRight={10}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={() => { setIsEditing(false); this._page.forceUpdatePage() }}
                    >
                        OK
                    </ElementRectangleButton>
                </div>
                :
                <div
                    style={style}
                >

                    <ElementRectangleButton
                        marginRight={10}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={() => { setIsEditing(true); this._page.forceUpdatePage() }}
                    >
                        Edit choices
                    </ElementRectangleButton>
                </div>
        )
    }

    // ------------------------- value of an array or map property -------------------------

    private _ElementArrayPropertyValue = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        const style = {
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-start",
            paddingLeft: 7,
            marginTop: 4,
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                {category[propertyName]["value"].map((element: string, index: number) => {
                    return (
                        <this._ElementArrayPropertyValueItem
                            key={`${propertyName}-${element}-${index}`}
                            propertyName={propertyName}
                            // string array
                            propertyValue={category[propertyName]["value"]}
                            // index in the string array
                            index={index}
                        ></this._ElementArrayPropertyValueItem>
                    );
                })}
                <this._ElementArrayPropertyAddItemButton
                    category={category}
                    propertyName={propertyName}
                />
            </div>
        );
    };

    // propertyValue is a string array
    private _ElementArrayPropertyValueItem = ({ propertyName, propertyValue, index }: {
        propertyName: string;
        propertyValue: string[];
        index: number;
    }) => {
        const [localItemValue, setLocalItemValue] = React.useState(propertyValue[index]);

        const [isEditing, setIsEditing] = React.useState(false);
        const refSubElement = React.useRef<HTMLDivElement>(null);
        const refIsNew = React.useRef(false);

        React.useEffect(() => {
            if (propertyName === this.getNewArrayPropertyItemAddress()[1] && index === this.getNewArrayPropertyItemAddress()[2]) {
                refIsNew.current = true;
                setIsEditing(true);
                this.setNewArrayPropertyItemAddress([]);
            }
        }, [])

        return (
            <ElementArrayPropertyItem refSubElement={refSubElement}>
                <this._ElementArrayPropertyValueItemContent
                    isEditing={isEditing}
                    localItemValue={localItemValue}
                    setLocalItemValue={setLocalItemValue}
                ></this._ElementArrayPropertyValueItemContent>
                <this._ElementArrayAndMapPropertyValueItemControls
                    propertyValue={propertyValue}
                    index={index}
                    isEditing={isEditing}
                    setIsEditing={setIsEditing}
                    setLocalItemValue={setLocalItemValue as (value: string | [string, string]) => void}
                    localItemValue={localItemValue}
                    refSubElement={refSubElement}
                    refIsNew={refIsNew}
                ></this._ElementArrayAndMapPropertyValueItemControls>
            </ElementArrayPropertyItem>
        )
    };

    private _ElementArrayPropertyValueItemContent = ({ isEditing, localItemValue, setLocalItemValue }: {
        isEditing: boolean;
        localItemValue: string;
        setLocalItemValue: (value: string) => void;
    }) => {
        const style = {
            backgroundColor: "rgba(0,0,0,0)",
            width: "70%",
            border: "solid 1px rgb(190, 190, 190)",
            paddingLeft: "6px",
            outline: "none",
            fontSize: "13px",
            background: "white",
        } as React.CSSProperties;

        if (isEditing) {
            return (
                <input
                    style={style}
                    value={localItemValue}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        event.preventDefault();
                        setLocalItemValue(event.target.value);
                    }}
                ></input>
            );
        } else {
            return (
                <div
                    style={{
                        paddingLeft: "7px",
                        fontSize: "13px",
                    }}
                >
                    {localItemValue}
                </div>
            );
        }
    };

    private _ElementMapPropertyValue = ({ propertyName, category }: {
        propertyName: string;
        category: Record<string, any>;
    }) => {
        const style = {
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-start",
            paddingLeft: 7,
            marginTop: 4,
        } as React.CSSProperties;

        return (
            <div
                style={style}
            >
                {category[propertyName]["value"].map((element: [string, string], index: number) => {
                    return (
                        <this._ElementMapPropertyValueItem
                            // "A,B" and "C" are another pair than "A" and "B,C": with the same key a moved row would keep its texts
                            key={JSON.stringify([propertyName, element, index])}
                            propertyName={propertyName}
                            // string array
                            propertyValue={category[propertyName]["value"]}
                            // index in the string array
                            index={index}
                        ></this._ElementMapPropertyValueItem>
                    );
                })}
                <this._ElementArrayPropertyAddItemButton
                    category={category}
                    propertyName={propertyName}
                />
            </div>
        );
    };

    // propertyValue is an array with elements in form of 2-element string array ["ABC", "DEF"].
    private _ElementMapPropertyValueItem = ({ propertyValue, index, propertyName }: {
        propertyValue: [string, string][];
        index: number;
        propertyName: string;
    }) => {
        const [localItemValue, setLocalItemValue] = React.useState(propertyValue[index]);

        const [isEditing, setIsEditing] = React.useState(false);
        const refSubElement = React.useRef<HTMLDivElement>(null);
        const refIsNew = React.useRef(false);

        React.useEffect(() => {
            if (propertyName === this.getNewArrayPropertyItemAddress()[1] && index === this.getNewArrayPropertyItemAddress()[2]) {
                refIsNew.current = true;
                setIsEditing(true);
                this.setNewArrayPropertyItemAddress([]);
            }
        }, [])

        return (
            <ElementArrayPropertyItem refSubElement={refSubElement}>

                <this._ElementMapPropertyValueItemContent
                    isEditing={isEditing}
                    localItemValue={localItemValue}
                    setLocalItemValue={setLocalItemValue}
                ></this._ElementMapPropertyValueItemContent>
                <this._ElementArrayAndMapPropertyValueItemControls
                    propertyValue={propertyValue}
                    index={index}
                    isEditing={isEditing}
                    setIsEditing={setIsEditing}
                    setLocalItemValue={setLocalItemValue as (value: string | [string, string]) => void}
                    localItemValue={localItemValue}
                    refSubElement={refSubElement}
                    refIsNew={refIsNew}
                ></this._ElementArrayAndMapPropertyValueItemControls>

            </ElementArrayPropertyItem>
        )
    };

    private _ElementMapPropertyValueItemContent = ({ isEditing, localItemValue, setLocalItemValue }: {
        isEditing: boolean;
        localItemValue: [string, string];
        setLocalItemValue: (value: [string, string]) => void;
    }) => {
        const style = {
            display: "flex",
            flexDirection: "row",
            width: "80%",
            paddingLeft: "6px",
            outline: "none",
            fontSize: "13px",
            fontFamily: defaultFontFamily,
        } as React.CSSProperties;

        const styleInput = {
            backgroundColor: "rgba(0,0,0,0)",
            width: "45%",
            border: "solid 1px rgb(190, 190, 190)",
            paddingLeft: "6px",
            outline: "none",
            fontSize: "13px",
            background: "white",
            boxSizing: "border-box",
            fontFamily: defaultFontFamily,
        } as React.CSSProperties;

        const styleDiv = {
            width: "45%",
            border: "solid 1px rgba(190, 190, 190, 0)",
            paddingLeft: "6px",
            outline: "none",
            fontSize: "13px",
            boxSizing: "border-box",
            fontFamily: defaultFontFamily,
        } as React.CSSProperties;

        if (isEditing) {
            return (
                <div style={style}>
                    <input
                        style={styleInput}
                        value={localItemValue[0]}
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                            event.preventDefault();
                            setLocalItemValue([event.target.value, localItemValue[1]]);
                        }}
                    ></input>{" "}
                    <input
                        style={styleInput}
                        value={localItemValue[1]}
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                            event.preventDefault();
                            setLocalItemValue([localItemValue[0], event.target.value]);
                        }}
                    ></input>{" "}
                </div>
            );
        } else {
            return (
                <div style={style}>
                    <div
                        style={styleDiv}
                    >
                        {localItemValue[0]}
                    </div>
                    <div
                        style={styleDiv}
                    >
                        {localItemValue[1]}
                    </div>
                </div>
            );
        }
    };

    private _ElementArrayPropertyAddItemButton = ({ category, propertyName }: {
        category: Record<string, any>;
        propertyName: string;
    }) => {

        const style = {
            marginTop: "5px",
            marginBottom: "6px",
        } as React.CSSProperties;

        const addItem = () => {
            if (category[propertyName]["type"] === "[string,string][]") {
                const stringArray = category[propertyName]["value"];
                stringArray.push(["", ""]);
            } else {
                const stringArray = category[propertyName]["value"];
                stringArray.push("");
            }
            this._page.forceUpdatePage();
        };

        return (
            <div
                style={style}
            >
                <ElementRectangleButton
                    marginRight={10}
                    paddingTop={3}
                    paddingBottom={3}
                    paddingLeft={5}
                    paddingRight={5}
                    handleClick={() => {
                        addItem();
                        const stringArray = category[propertyName]["value"];
                        this.setNewArrayPropertyItemAddress([this._page.getSelectedCategoryName(), propertyName, stringArray.length - 1]);
                    }}
                >
                    Add item
                </ElementRectangleButton>
            </div>
        )
    }

    /**
     * The controls buttons on each item for map and array property
     */
    private _ElementArrayAndMapPropertyValueItemControls = ({ propertyValue, index, isEditing, setIsEditing, setLocalItemValue, localItemValue, refSubElement, refIsNew }: {
        propertyValue: (string | [string, string])[];
        index: number;
        isEditing: boolean;
        setIsEditing: React.Dispatch<React.SetStateAction<boolean>>;
        setLocalItemValue: (value: string | [string, string]) => void;
        localItemValue: string | [string, string];
        refSubElement: React.RefObject<HTMLDivElement | null>;
        // whether the item was just added and not confirmed yet
        refIsNew: React.RefObject<boolean>;
    }) => {

        const deleteItem = () => {
            propertyValue.splice(index, 1);
            this._page.forceUpdatePage();
        };

        const moveUp = () => {
            if (index === 0) {
                return;
            } else {
                const itemValue = propertyValue[index];
                propertyValue.splice(index, 1);
                propertyValue.splice(index - 1, 0, itemValue);
            }
            this._page.forceUpdatePage();
        };

        const moveDown = () => {
            if (index === propertyValue.length - 1) {
                return;
            } else {
                const itemValue = propertyValue[index];
                propertyValue.splice(index, 1);
                propertyValue.splice(index + 1, 0, itemValue);
            }
            this._page.forceUpdatePage();
        };

        return (
            isEditing ?
                <div
                    style={{
                        display: "inline-flex",
                    }}
                >
                    <ElementRectangleButton
                        marginRight={10}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={() => {
                            propertyValue[index] = localItemValue;
                            refIsNew.current = false;
                            setIsEditing(false);
                            this._page.forceUpdatePage();
                        }}
                    >
                        OK
                    </ElementRectangleButton>
                    <ElementRectangleButton
                        marginRight={10}
                        paddingTop={3}
                        paddingBottom={3}
                        paddingLeft={5}
                        paddingRight={5}
                        handleClick={() => {
                            if (refIsNew.current) {
                                deleteItem();
                                return;
                            }
                            setLocalItemValue(propertyValue[index]);
                            setIsEditing(false);
                            this._page.forceUpdatePage();
                        }}
                    >
                        Cancel
                    </ElementRectangleButton>
                </div>
                :
                <div
                    style={{
                        display: "none",
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                    }}
                    ref={refSubElement}
                >
                    <ElementArrayPropertyItemRight
                        onClick={() => {
                            setIsEditing(true);
                            this._page.forceUpdatePage();
                        }}
                    >
                        <img
                            style={{
                                height: "15px",
                            }}
                            src={`${getBasePath()}/webpack/resources/webpages/modify-symbol.svg`}
                        ></img>
                    </ElementArrayPropertyItemRight>
                    <ElementArrayPropertyItemRight
                        onClick={() => {
                            deleteItem();
                        }}
                    >
                        <img
                            style={{
                                height: "13px",
                            }}
                            src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                        ></img>
                    </ElementArrayPropertyItemRight>
                    <ElementArrayPropertyItemRight
                        onClick={() => {
                            moveUp();
                        }}
                    >
                        &#8593;
                    </ElementArrayPropertyItemRight>
                    <ElementArrayPropertyItemRight
                        onClick={() => {
                            moveDown();
                        }}
                    >
                        &#8595;
                    </ElementArrayPropertyItemRight>
                </div>
        )
    }

    // ------------------------- getters and setters -------------------------

    getNewArrayPropertyItemAddress = (): (string | number)[] => {
        return this.newArrayPropertyItemAddress;
    }

    setNewArrayPropertyItemAddress = (newAddress: (string | number)[]) => {
        this.newArrayPropertyItemAddress = newAddress;
    }
}
