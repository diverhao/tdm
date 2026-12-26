import * as React from "react";
import { defaultFontSize, defaultFontFamily } from "../../../common/GlobalVariables";

/** A line in the sidebar with a text on the left and an input on the right. */
export const sidebarFormStyle: React.CSSProperties = {
    display: "inline-flex",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 2,
    marginBottom: 2,
};

export const sidebarInputStyle: React.CSSProperties = {
    width: "70%",
    fontFamily: defaultFontFamily,
    fontSize: defaultFontSize,
};

/** The title of a group of settings in the sidebar of the Canvas or of several widgets. */
export const SidebarSectionTitle = ({ children }: { children?: React.ReactNode }) => {
    return (
        <div
            style={{
                marginTop: 2,
                marginBottom: 2,
            }}
        >
            <b>{children}</b>
        </div>
    );
};

/** The title of a group of settings, with space for buttons on the right. */
export const SidebarBlockTitle = ({ children }: { children?: React.ReactNode }) => {
    return (
        <div
            style={{
                marginTop: 2,
                marginBottom: 2,
                width: "100%",
                display: "inline-flex",
                justifyContent: "space-between",
                alignItems: "center",
            }}
        >
            {children}
        </div>
    );
};

/** A group of settings, one below the other. */
export const SidebarBlockBody = ({ children }: { children?: React.ReactNode }) => {
    return (
        <div
            style={{
                display: "inline-flex",
                flexDirection: "column",
                justifyContent: "center",
                marginTop: 2,
                marginBottom: 2,
                width: "100%",
            }}
        >
            {" "}
            {children}
        </div>
    );
};

/** An empty line between two groups of settings. */
export const SidebarHorizontalLine = () => {
    return <div>&nbsp;</div>;
};
