/** Whether files are dragged over the window, not a text or a part of the page. */
export const isFileDragEvent = (event: DragEvent): boolean => {
    const dataTransfer = event.dataTransfer;
    if (dataTransfer === null) {
        return false;
    }
    if (dataTransfer.files.length > 0) {
        return true;
    }
    for (const item of Array.from(dataTransfer.items)) {
        if (item.kind === "file") {
            return true;
        }
    }
    return Array.from(dataTransfer.types).includes("Files");
};
