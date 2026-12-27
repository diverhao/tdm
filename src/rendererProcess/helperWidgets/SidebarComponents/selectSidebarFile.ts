import { g_widgets1 } from "../../global/GlobalVariables";

/** The part of the sidebar that asks for a file. An entry of a list has an index, which changes when the list is edited. */
type type_fileField = {
    getMainWidget: () => { getWidgetKey: () => string },
    getIndex?: () => number,
    getItems?: () => { getMembers: () => unknown[] },
};

/** The fields that wait for a file, by the number of their request. A cancelled dialog sends no answer. */
const waitingFields = new Map<number, WeakRef<type_fileField>>();
let lastRequestNumber = 0;

/** Let the user select a file for a field of the sidebar. They can go on editing while the dialog is open. */
export function selectSidebarFile(field: type_fileField, filterType: string) {
    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
    const requestNumber = ++lastRequestNumber;
    waitingFields.set(requestNumber, new WeakRef(field));
    displayWindowClient.getIpcManager().sendFromRendererProcess("select-a-file", {
        options: {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: field.getMainWidget().getWidgetKey(),
            itemIndex: field.getIndex?.(),
            filterType: filterType,
            requestNumber: requestNumber,
        }
    });
}

/**
 * Find where the selected file belongs now.
 *
 * @param options what was sent with the request
 * @returns the options with the present index of the entry, or undefined if the field cannot be edited any more: the
 *          entry or the widget was deleted, the display was replaced or it runs
 */
export function findSelectedFileOptions(options: Record<string, any>): Record<string, any> | undefined {
    const { requestNumber, widgetKey } = options;
    if (requestNumber === undefined) {
        // not from the sidebar
        return options;
    }
    const field = waitingFields.get(requestNumber)?.deref();
    waitingFields.delete(requestNumber);
    if (field === undefined || !g_widgets1.isEditing() || g_widgets1.getWidget(widgetKey, true) !== field.getMainWidget()) {
        return undefined;
    }
    if (field.getItems !== undefined && !field.getItems().getMembers().includes(field)) {
        return undefined;
    }
    return { ...options, itemIndex: field.getIndex?.() };
}
