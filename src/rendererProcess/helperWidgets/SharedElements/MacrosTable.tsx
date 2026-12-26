import * as React from "react"
import { defaultFontSize } from "../../../common/GlobalVariables";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "../SidebarComponents/commitSidebarEdit";
import { type_macro_tdl, type_macros_tdl } from "../../../common/types/type_widget_tdl";

const disableImageDrag = (children: React.ReactNode): React.ReactNode => {
    return React.Children.map(children, (child) => {
        if (!React.isValidElement(child)) {
            return child;
        }

        if (typeof child.type === "string" && child.type === "img") {
            return React.cloneElement(child as React.ReactElement<any>, {
                draggable: false,
            });
        }

        const childChildren = (child.props as { children?: React.ReactNode }).children;
        if (childChildren === undefined) {
            return child;
        }

        return React.cloneElement(child as React.ReactElement<any>, {
            children: disableImageDrag(childChildren),
        });
    });
};

type type_row = {
    key: string;
    cell1: React.ReactNode;
    cell2: React.ReactNode;
};

/** A table with two columns, a button that adds a row and in each row a button that deletes it. */
const renderTable = (headlineName1: string, headlineName2: string, rows: type_row[], addRow: () => void, deleteRow: (index: number) => void) => {
    return (
        <table
            style={{
                margin: 0,
                padding: 0,
                borderSpacing: 0,
                width: "100%",
            }}
        >
            <tbody>
                {/* head line row */}
                <ElementMacroTr index={0}>
                    <ElementMacroTd style={{ width: "40%" }}>
                        <b>{headlineName1}</b>
                    </ElementMacroTd>
                    <ElementMacroTd
                        style={{
                            borderLeft: "1px solid #dddddd",
                            paddingLeft: 3,
                            width: "50%",
                        }}
                    >
                        <b>{headlineName2}</b>
                    </ElementMacroTd>
                    <ElementMacroTd style={{ width: "10%" }}>
                        <ElementButton onClick={addRow}>
                            <img
                                src={`${getBasePath()}/webpack/resources/webpages/add-symbol.svg`}
                                style={{
                                    width: "60%",
                                    height: "60%",
                                }}
                            ></img>
                        </ElementButton>
                    </ElementMacroTd>
                </ElementMacroTr>

                {/* data rows */}
                {rows.map(({ key, cell1, cell2 }, index) => {
                    return (
                        <ElementMacroTr key={key} index={index + 1}>
                            <ElementMacroTd style={{ width: "40%" }}>
                                {cell1}
                            </ElementMacroTd>
                            <ElementMacroTd
                                style={{
                                    borderLeft: "1px solid #dddddd",
                                    width: "50%",
                                }}
                            >
                                {cell2}
                            </ElementMacroTd>
                            <ElementMacroTd style={{ width: "10%" }}>
                                <ElementButton onClick={() => deleteRow(index)}>
                                    <img
                                        src={`${getBasePath()}/webpack/resources/webpages/delete-symbol.svg`}
                                        style={{
                                            width: "50%",
                                            height: "50%",
                                        }}
                                    ></img>
                                </ElementButton>
                            </ElementMacroTd>
                        </ElementMacroTr>
                    );
                })}
            </tbody>
        </table>
    );
};

/**
 * Used on sidebar, for Canvas, Action Button (open display), Embedded Display, and PvTable setting page
 */
export const ElementMacrosTable = ({ headlineName1, headlineName2, macrosData }: {
    headlineName1: string,
    headlineName2: string,
    macrosData: type_macros_tdl,
}) => {
    const [, forceUpdate] = React.useState({});

    const registerAction = () => {
        g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    };

    const renderInput = (rowIndex: number, columnIndex: number) => {
        return (
            <ElementMacroInput
                getStoredValue={() => macrosData[rowIndex][columnIndex]}
                storeValue={(newValue: string) => {
                    macrosData[rowIndex][columnIndex] = newValue;
                    registerAction();
                }}
            ></ElementMacroInput>
        );
    };

    return renderTable(
        headlineName1,
        headlineName2,
        macrosData.map(([name, value]: type_macro_tdl, index: number) => ({
            key: `macros-${name}-${value}-${index}`,
            cell1: renderInput(index, 0),
            cell2: renderInput(index, 1),
        })),
        () => {
            macrosData.push(["", ""]);
            registerAction();
            forceUpdate({});
        },
        (index: number) => {
            macrosData.splice(index, 1);
            registerAction();
            forceUpdate({});
        },
    );
}

/**
 * One column of data, but show 2 columns: the 1st column is index
 *
 * It can be used in ByteMonitor bit names
 */
export const ElementMacrosTableSingleColumnData = ({ headlineName1, headlineName2, macrosData, widgetKey, indexOffset }: {
    headlineName1: string,
    headlineName2: string,
    macrosData: string[],
    widgetKey: string,
    indexOffset: number,
}) => {
    const [, forceUpdate] = React.useState({});

    return renderTable(
        headlineName1,
        headlineName2,
        macrosData.map((item: string, index: number) => ({
            key: `macros-${item}-${index}`,
            cell1: index + indexOffset,
            cell2: (
                <ElementMacroInput
                    getStoredValue={() => macrosData[index]}
                    storeValue={(newValue: string) => {
                        macrosData[index] = newValue;
                        commitSidebarEdit(widgetKey);
                    }}
                ></ElementMacroInput>
            ),
        })),
        () => {
            macrosData.push("");
            commitSidebarEdit(widgetKey);
            forceUpdate({});
        },
        (index: number) => {
            macrosData.splice(index, 1);
            commitSidebarEdit(widgetKey);
            forceUpdate({});
        },
    );
}

/** The enter key stores the text, leaving the field without it shows the stored one again. */
const ElementMacroInput = ({ getStoredValue, storeValue }: { getStoredValue: () => string, storeValue: (newValue: string) => void }) => {
    const refElement = React.useRef<HTMLInputElement>(null);
    const [value, setValue] = React.useState(getStoredValue());
    return (
        <form
            onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                if (getStoredValue() !== value) {
                    storeValue(value);
                }
            }}
            style={{
                display: "inline-flex",
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginTop: 2,
                marginBottom: 2,
                width: "95%",
                paddingLeft: 3
            }}
        >

            <input
                ref={refElement}
                type={"text"}
                spellCheck={false}
                placeholder={""}
                onChange={(event) => {
                    event.preventDefault();
                    setValue(event.target.value);
                }}
                value={value}
                style={{
                    width: "100%",
                    padding: 0,
                    margin: 0,
                    border: 0,
                    outline: "none",
                    backgroundColor: "rgba(0, 0, 0, 0)",
                    cursor: "text",
                }}
                onFocus={() => {
                    if (refElement.current !== null) {
                        refElement.current.style["outline"] = "solid 1px black";
                    }
                }}
                onBlur={() => {
                    if (refElement.current !== null) {
                        refElement.current.style["outline"] = "solid 0px black";
                    }
                    setValue(getStoredValue());
                }}
            >
            </input>
        </form>
    )
}

export const ElementMacroTr = ({ index, children }: any) => {
    return (
        <tr
            style={{
                backgroundColor: index % 2 === 1 ? "rgba(245, 245, 245, 0)" : "rgba(245, 245, 245, 1)",
            }}
        >
            {children}
        </tr>
    )
}

export const ElementMacroTd = ({ children, style }: any) => {
    return (
        <td
            style={{
                padding: 0,
                margin: 0,
                height: defaultFontSize * 1.5,
                ...style
            }}
        >
            {children}
        </td>
    )
}

export const ElementButton = ({ children, onClick, style }: { children?: React.ReactNode; onClick?: (event: React.MouseEvent<HTMLDivElement>) => void; style?: React.CSSProperties }) => {
    const refElement = React.useRef<HTMLDivElement>(null);
    return (
        <div
            ref={refElement}
            style={{
                width: 20,
                aspectRatio: "1/1",
                opacity: 0.3,
                display: "inline-flex",
                justifyContent: "center",
                alignItems: "center",
                cursor: "pointer",
                fontSize: 20,
                ...style,
            }}
            onMouseEnter={() => {
                if (refElement.current !== null) {
                    refElement.current.style["opacity"] = "1";
                }
            }}
            onMouseLeave={() => {
                if (refElement.current !== null) {
                    refElement.current.style["opacity"] = "0.3";
                }
            }}
            onClick={onClick}
        >
            {disableImageDrag(children)}
        </div>
    )
}
