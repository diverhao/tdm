import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import { PvTable } from "../../widgets/PvTable/PvTable";

/**
 * Represents the columns of a PV Table in the sidebar.
 */
export class SidebarPvTableProperties extends SidebarComponent {
    _Element = () => {
        const [propertyNamesStr, setPropertyNamesStr] = React.useState<string>(`${(this.getMainWidget() as PvTable).getFieldlNames()}`);

        return (
            <form
                spellCheck={false}
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => this.updateWidget(event, propertyNamesStr)}
                style={this.getFormStyle()}
            >
                <this._ElementInputLabel
                    value={propertyNamesStr}
                    setValue={setPropertyNamesStr}
                    readableText={"PV Table properites"}
                    updater={(newValue: string) => { this.updateWidget(undefined, newValue) }}
                >
                    Properties:
                </this._ElementInputLabel>
                <input
                    style={{ ...this.getInputStyle() }}
                    type="text"
                    name="propertyName"
                    value={propertyNamesStr}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        event.preventDefault();
                        setPropertyNamesStr(event.target.value);
                    }}
                    // must use enter to change the value
                    onBlur={() => {
                        setPropertyNamesStr(`${(this.getMainWidget() as PvTable).getFieldlNames()}`);
                    }}
                />
            </form>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        const mainWidget = this.getMainWidget() as PvTable;

        const newPropertyNames = `${propertyValue}`.split(",").map(propertyName => propertyName.trim()).filter(propertyName => propertyName !== "");
        // field names do not contain commas
        if (`${newPropertyNames}` === `${mainWidget.getFieldlNames()}`) {
            return;
        }
        mainWidget.setFieldNames(newPropertyNames);

        commitSidebarEdit(this.getWidgetKey());
    };
}
