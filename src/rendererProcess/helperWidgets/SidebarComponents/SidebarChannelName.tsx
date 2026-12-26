import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { commitSidebarEdit } from "./commitSidebarEdit";
import { SidebarComponent } from "./SidebarComponent";
import { useChannelNameHint } from "../ChannelNameHint/useChannelNameHint";

export class SidebarChannelName extends SidebarComponent {
    // show another name, assigned inside _Element
    setChannelName: (newName: string) => void = () => { };

    /**
     * Channel name in the TDL, a new widget does not have one.
     */
    private getChannelName = (): string => {
        return this.getMainWidget().getChannelNamesLevel0()[0] ?? "";
    };

    private channelKey = (name: string) => {
        const expanded = this.getMainWidget().getAllMacros().apply(name);
        return g_widgets1.getChannelsManager().keyFor(expanded);
    };

    _Element = () => {
        const [channelName, setChannelName] = React.useState<string>(this.getChannelName());
        this.setChannelName = setChannelName;
        const channelNameColor = this.channelKey(channelName) !== undefined ? "black" : "red";

        const inputElementRef = React.useRef<HTMLInputElement>(null);
        const formElementRef = React.useRef<HTMLFormElement>(null);

        const channelNameHint = useChannelNameHint(
            () => {
                if (inputElementRef.current === null || formElementRef.current === null) {
                    return undefined;
                }
                const rectInput = inputElementRef.current.getBoundingClientRect();
                const rectForm = formElementRef.current.getBoundingClientRect();
                return {
                    left: 0,
                    top: rectInput.top - rectForm.top + rectInput.height,
                    width: rectForm.width - 5,
                    maxHeight: 200,
                };
            },
            (newChannelName: string) => {
                this.updateWidget(undefined, newChannelName);
                setChannelName(newChannelName);
                channelNameHint.hide();
            }
        );

        return (
            <form
                ref={formElementRef}
                onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                    this.updateWidget(event, channelName);
                    channelNameHint.hide();
                }}
                style={{ ...this.getFormStyle(), position: "relative" }}
            >
                <this._ElementInputLabel
                    value={channelName}
                    setValue={setChannelName}
                    readableText={"Channel Name"}
                    updater={(newValue: string) => this.updateWidget(undefined, newValue)}
                >
                    Name:
                </this._ElementInputLabel>

                <input
                    ref={inputElementRef}
                    style={{ ...this.getInputStyle(), color: channelNameColor }}
                    type="string"
                    name="channel-name"
                    value={channelName}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        setChannelName(event.target.value);
                        channelNameHint.search(event.target.value);
                    }}
                    // must use enter to change the value
                    onBlur={() => {
                        channelNameHint.hide();
                        setChannelName(this.getChannelName());
                    }}
                />
                {channelNameHint.element}
            </form>
        );
    };

    updateWidget = (event: React.SyntheticEvent | null | undefined, propertyValue: number | string | number[] | string[] | boolean | undefined) => {
        event?.preventDefault();

        if (typeof propertyValue !== "string") {
            return;
        }

        if (propertyValue === this.getChannelName()) {
            return;
        } else {
            this.setPropertyValue(propertyValue);
        }

        commitSidebarEdit(this.getWidgetKey());
    };

    setPropertyValue = (newValue: string) => {
        this.getMainWidget().getChannelNamesLevel0()[0] = newValue;
    }
}
