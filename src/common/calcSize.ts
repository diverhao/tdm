/** The size of a sample. A number has the size 1, the name of a field too. That is about 10 bytes in a message. */
export const calcSize = (data: unknown): number => {
    if (typeof data === "string") return 1 + Math.floor(data.length / 10);
    if (typeof data !== "object" || data === null) return 1;
    // the elements of an array have the same type
    if (Array.isArray(data) && typeof data[0] !== "object" && typeof data[0] !== "string") return data.length;
    const items = Object.values(data);
    return items.reduce<number>((size, item) => size + calcSize(item), Array.isArray(data) ? 0 : items.length);
};
