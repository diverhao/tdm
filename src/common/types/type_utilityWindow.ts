/**
 * Every widget that can fill a window of its own, see UtilityWindowFactory.
 *
 * It has its own file so that the main window, which checks IPC messages, does not load all widget definitions.
 */
export const utilityWindowTypes = [
    "Probe", "PvTable", "DataViewer", "ProfilesViewer", "LogViewer", "TdlViewer", "TextEditor",
    "Terminal", "Calculator", "ChannelGraph", "CaSnooper", "Casw", "PvMonitor", "Help",
    "FileConverter", "Talhk", "FileBrowser", "SeqGraph",
] as const;

export type type_utilityWindowType = typeof utilityWindowTypes[number];
