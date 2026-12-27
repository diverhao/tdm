import * as React from "react";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import { splitChannelNames } from "../../channel/splitChannelNames";
import { PvTable } from "../../widgets/PvTable/PvTable";
import { stripIaDeclaration } from "../../../common/Epics";
import { Log } from "../../../common/Log";

/**
 * Represents the channel names component in the sidebar of the PV Table. <br>
 *
 * It is different from the SidebarChannelName. This one accepts multiple PV names, separated by commas.
 */
export class SidebarChannelNames extends SidebarComponent {
    /**
     * The names as typed, one for each row of the table
     */
    private getChannelNames = (): string[] => {
        return (this.getMainWidget() as PvTable).getChannelNamesLevel5();
    };

    _Element = () => {
        const [channelNamesStr, setChannelNamesStr] = React.useState<string>(`${this.getChannelNames()}`);

        return (
            <form
                spellCheck={false}
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    this.updateWidget(event, channelNamesStr);
                    setChannelNamesStr(`${this.getChannelNames()}`);
                }}
                style={this.getFormStyle()}
            >
                <this._ElementInputLabel
                    value={`${channelNamesStr}`}
                    setValue={setChannelNamesStr}
                    readableText={"Channel Names"}
                    updater={(newValue: string) => {
                        this.updateWidget(undefined, newValue);
                        setChannelNamesStr(`${this.getChannelNames()}`);
                    }}
                >
                    Name:
                </this._ElementInputLabel>
                <input
                    style={{ ...this.getInputStyle() }}
                    type="text"
                    name="channelName"
                    value={channelNamesStr}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        const newVal = event.target.value;
                        setChannelNamesStr(newVal);
                    }}
                    // must use enter to change the value
                    onBlur={() => {
                        setChannelNamesStr(`${this.getChannelNames()}`);
                    }}
                />
            </form>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        const oldChannelNames = this.getChannelNames();
        // also when the table has empty rows, which are not in the new list
        if (propertyValue === `${oldChannelNames}`) {
            return;
        }

        const channelNames = splitChannelNames(`${propertyValue}`, /,/);
        // the columns of the table show the record fields, so a new name has none
        const isIgnored = (channelName: string) => stripIaDeclaration(channelName).includes(".") && !oldChannelNames.includes(channelName);
        const ignoredChannelNames = channelNames.filter(isIgnored);
        if (ignoredChannelNames.length > 0) {
            Log.warn("Channel names with a dot cannot be added to the PV Table here, ignore", ignoredChannelNames.join(", "));
        }

        // a name that is ignored does not replace the one that was at its place
        const newChannelNames = channelNames.flatMap((channelName, index) => {
            if (!isIgnored(channelName)) {
                return [channelName];
            }
            const oldChannelName = oldChannelNames[index];
            return oldChannelName && !channelNames.includes(oldChannelName) ? [oldChannelName] : [];
        });
        if (newChannelNames.length === oldChannelNames.length && newChannelNames.every((channelName, index) => channelName === oldChannelNames[index])) {
            return;
        }
        (this.getMainWidget() as PvTable).setChannelNames(newChannelNames);

        commitSidebarEdit(this.getWidgetKey());
    };
}
