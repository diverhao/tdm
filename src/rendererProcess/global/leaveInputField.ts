/**
 * Take the focus from the input field that has it. The display prevents the default action of the mouse in editing mode, so
 * a click on it would leave the focus in the sidebar, and the keyboard shortcuts would not work on the clicked widget.
 */
export const leaveInputField = (): void => {
    const element = document.activeElement as HTMLElement | null;
    if (element !== null && element !== document.body) {
        element.blur?.();
    }
};
