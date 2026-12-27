import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { ChannelNameLookup } from "./ChannelNameLookup";

type type_hintPlace = { left: number; top: number; width: number; maxHeight: number };

/**
 * The list of suggested channel names below a text input.
 *
 * Call `search` when the text changes and `hide` when it is submitted or left, and put `element`
 * next to the input.
 *
 * @param getPlace Calculates the position of the list when suggestions arrive, or returns undefined
 * when the input is gone.
 * @param selectHint Called with the name that the user clicks.
 */
export const useChannelNameHint = (getPlace: () => type_hintPlace | undefined, selectHint: (channelName: string) => void) => {
    const [channelNames, setChannelNames] = React.useState<string[]>([]);
    const [place, setPlace] = React.useState<type_hintPlace>({ width: 0, maxHeight: 0, left: 0, top: 0 });
    const [lookup] = React.useState(() => new ChannelNameLookup());
    React.useEffect(() => lookup.cancel, [lookup]);

    const search = (text: string) => {
        // until the answer arrives, only the names that also fit the new text can still be selected
        const newText = text.trim().toLowerCase();
        setChannelNames(names => names.filter(name => name.toLowerCase().includes(newText)));
        void lookup.search(text, (newChannelNames: string[]) => {
            const newPlace = getPlace();
            if (newChannelNames.length > 0 && newPlace !== undefined) {
                setPlace(newPlace);
                setChannelNames(newChannelNames);
            } else {
                setChannelNames([]);
            }
        });
    };

    const hide = () => {
        lookup.cancel();
        setChannelNames([]);
    };

    const ChannelNameHintElement = g_widgets1.getRoot().getDisplayWindowClient().getChannelNameHint()._Element;
    const element = (
        <ChannelNameHintElement
            show={channelNames.length > 0}
            additionalStyle={place}
            channelNames={channelNames}
            selectHint={selectHint}
        ></ChannelNameHintElement>
    );

    return { search, hide, element };
};
