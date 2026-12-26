import type * as React from "react";

/**
 * Whether this key completes the text in an input box.
 *
 * The input boxes, menus and check boxes of a display are not in a `<form>`: Chromium needs more time for each form
 * the more of them there are, 2 s to create 2500 menus. So nothing submits the text for us.
 */
export const isEnterKey = (event: React.KeyboardEvent): boolean => {
    // the Enter key that ends the input of a Chinese or Japanese word is not for us
    return event.key === "Enter" && !event.nativeEvent?.isComposing;
};
