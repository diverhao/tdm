/** The thin line around a button in the traditional look. The contemporary look has none. */
export const calcButtonOutline = (appearance: string): string => {
    return appearance === "traditional" ? "solid 1px rgba(100, 100, 100, 0.5)" : "none";
};
