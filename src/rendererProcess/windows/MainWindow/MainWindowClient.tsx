import * as React from "react";

import { MainWindowProfileEditPage } from "../../../rendererProcess/mainWindow/MainWindowProfileEditPage";
import { MainWindowStartupPage } from "../../../rendererProcess/mainWindow/MainWindowStartupPage";
import { MainWindowProfileRunPage } from "../../../rendererProcess/mainWindow/MainWindowProfileRunPage";
import { IpcManagerOnMainWindow } from "./IpcManagerOnMainWindow";
import { FontsData } from "../../../rendererProcess/global/FontsData";
import { Mouse } from "../../../rendererProcess/keyboard_mouse/Mouse";
import { PromptOnMainWindow } from "../../../rendererProcess/helperWidgets/Prompt/PromptOnMainWindow";
import { Log } from "../../../common/Log";
import { type_MainProcessMode } from "../../../common/types/type_widget_tdl";


export enum mainWindowState {
    "start",
    "edit",
    "run",
}

/**
 * Represent one main window on renderer process. <br>
 *
 * This class is instantiated by `MainWindow.html`. <br>
 *
 * There is at most one main window. Unlike the `DisplayWindowClient`, which contains a `Root` object
 * represting the display contents, we simply define the main window contents inside this class. <br>
 *
 * 3 pages are shown in the main window: startup page, profiles editor, and profile run page.
 */
export class MainWindowClient {
    forceUpdate: any;

    /**
     * Profiles is obtained from the main process via the "after-main-window-gui-created" event.
     */
    private _profiles: Record<string, Record<string, any>> = {};
    private _profilesFileName: string = "";
    private _selectedProfileName: string = "";
    private _editingProfileName: string = "";
    // false from a change on the start page until the main process has saved it
    private _isSaved: boolean = true;
    // number of the latest request to save, the main process tells which one it has carried out
    private _saveId = 0;
    // the profiles with the changes of the editor, which stays open until they are saved, and the name of the edited one
    private _editedProfiles: { profiles: Record<string, any>, editingProfileName: string } | undefined = undefined;

    // 3 pages: start, edit, and run
    private _profileEditPage: MainWindowProfileEditPage | undefined = undefined;
    private _startupPage: MainWindowStartupPage | undefined = undefined;
    private _profileRunPage: MainWindowProfileRunPage | undefined = undefined;
    private _state: mainWindowState = mainWindowState.start;

    private _logFileName: string = "";

    private readonly _ipcManager: IpcManagerOnMainWindow;
    private _processId: string = "";
    private _windowId: string = "";

    private _wsOpenerPort: number = -1;

    private _prompt: PromptOnMainWindow;

    private _envDefault: Record<string, any> = {};
    private _envOs: Record<string, any> = {};

    private _site: string = "";

    constructor(mainWindowId: string, ipcServerPort: number) {
        Mouse.disableImageAndTextDragging();
        Mouse.sendMissingMouseOut();
        this._loadCustomFonts();
        this._windowId = mainWindowId;
        this.setProcessId(mainWindowId);
        this._prompt = new PromptOnMainWindow();

        this._ipcManager = new IpcManagerOnMainWindow(this, ipcServerPort);
        this.getIpcManager().startToListen();
        this.getIpcManager().startToListenDragAndDrop();

        window.addEventListener("mousedown", this.handleMouseDown)
    }

    // ------------------------- fonts and mouse -------------------------

    /**
     * load fonts that come with TDM, these fonts are guaranteed to be available over different platforms
     */
    private _loadCustomFonts = () => {
        for (let font of Object.values(FontsData.g_fonts)) {
            for (let fontFace of Object.values(font)) {
                fontFace.load().then((ff) => {
                    Log.debug("Loading TDM local font --", ff.family);
                    document.fonts.add(fontFace);
                }).catch((reason: any) => {
                    Log.error(`${reason}`)
                });
            }
        }
    };

    /**
     * right button down event listener: invoke copy/cut/paste context menu
     */
    private handleMouseDown = (event: MouseEvent) => {
        if (event.button === 2) {
            Log.debug("Context menu invoked");
            const menu = [];
            // if an <input /> element, show paste
            if (event.target instanceof HTMLInputElement && document.activeElement instanceof HTMLInputElement) {
                menu.push("paste");
                const windowSelection = window.getSelection();
                if (windowSelection !== null && windowSelection.toString().length > 0) {
                    menu.unshift("cut");
                    menu.unshift("copy");
                }
            } else {
                const windowSelection = window.getSelection()
                if (windowSelection !== null && windowSelection.toString().length > 0) {
                    menu.unshift("copy");
                }
            }
            if (menu.length > 0) {
                this.getIpcManager().sendFromRendererProcess("main-window-show-context-menu", {
                    menu: menu as ("copy" | "cut" | "paste")[]
                });
            }
        }
    }

    // ------------------------- elements -------------------------

    getElement = (): React.JSX.Element => {
        return <this._Element></this._Element>;
    };

    private _Element = () => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdate = forceUpdate;
        return (
            <>
                {this.getState() === mainWindowState.start
                    ? this.getStartupPage()?.getElement()
                    : this.getState() === mainWindowState.edit
                        ? this.getProfileEditPage()?.getElement(this.getEditingProfileName())
                        : this.getProfileRunPage()?.getElement()}
            </>
        );
    };

    // ------------------------- profiles -------------------------

    /**
     * Get the JSON format profiles
    */
    getProfiles = (): Record<string, any> => {
        return this._profiles;
    };

    /**
     * Show the profiles of a file.
     */
    setProfiles = (newProfiles: Record<string, any>) => {
        this._profiles = structuredClone(newProfiles);
        this._isSaved = true;
        this._editedProfiles = undefined;
    };

    saveProfiles = () => {
        this._isSaved = false;
        this._editedProfiles = undefined;
        this.sendProfilesToSave(this.getProfiles());
    };

    /**
     * Save the changes of the editor. It stays open until handleProfilesSaved(), so that nothing is lost if they cannot
     * be saved.
     */
    saveEditedProfiles = (profiles: Record<string, any>, editingProfileName: string) => {
        this.setEditedProfiles(profiles, editingProfileName);
        this.sendProfilesToSave(profiles);
    };

    private sendProfilesToSave = (modifiedProfiles: Record<string, any>) => {
        this.getIpcManager().sendFromRendererProcess("save-profiles",
            {
                modifiedProfiles: modifiedProfiles,
                filePath1: this.getProfilesFileName(),
                saveId: this.getNextSaveId(),
            }
        );
    };

    getNextSaveId = (): number => {
        return ++this._saveId;
    };

    /**
     * The user chooses another file for the profiles.
     */
    saveProfilesAs = () => {
        this._editedProfiles = undefined;
        this.getIpcManager().sendFromRendererProcess("save-profiles-as",
            {
                modifiedProfiles: this.getProfiles()
            }
        );
    };

    /**
     * Whether the file has all changes that were made on the start page.
     */
    isSaved = (): boolean => {
        return this._isSaved;
    };

    setEditedProfiles = (profiles: Record<string, any>, editingProfileName: string) => {
        this._editedProfiles = { profiles, editingProfileName };
    };

    /**
     * The main process has saved the profiles that it got last. The editor only has newer changes from now on.
     *
     * @param saveId undefined after "Save profiles as", which always saves the latest profiles
     */
    handleProfilesSaved = (saveId: number | undefined) => {
        if (saveId !== undefined && saveId !== this._saveId) {
            // there is a newer request, which may still fail
            return;
        }
        const editedProfiles = this._editedProfiles;
        if (editedProfiles !== undefined) {
            this.setProfiles(editedProfiles.profiles);
            this.setEditingProfileName(editedProfiles.editingProfileName);
            this.getProfileEditPage()?.setOrigProfileName(editedProfiles.editingProfileName);
            this.forceUpdate({});
        }
        this._isSaved = true;
    };

    getProfilesFileName = () => {
        return this._profilesFileName;
    };

    setProfilesFileName = (newName: string) => {
        this._profilesFileName = newName;
    };

    getSelectedProfileName = () => {
        return this._selectedProfileName;
    };

    setSelectedProfileName = (newName: string) => {
        this._selectedProfileName = newName;
    };

    getSelectedProfile = () => {
        return this._profiles[this._selectedProfileName];
    };

    getEditingProfileName = () => {
        return this._editingProfileName;
    };

    setEditingProfileName = (newName: string) => {
        this._editingProfileName = newName;
    };

    getProfileCategory = (profileName: string, categoryName: string) => {
        const profile = this._profiles[profileName];
        if (profile !== undefined) {
            const category = profile[categoryName];
            if (category !== undefined) {
                return category;
            }
        }
        return undefined;
    };

    getProfileEntry = (profileName: string, categoryName: string, entryName: string) => {
        const category = this.getProfileCategory(profileName, categoryName);
        if (category !== undefined) {
            const entry = category[entryName];
            if (entry !== undefined) {
                return entry;
            }
        }
        return undefined;
    };

    // ------------------------- getters and setters -------------------------

    getState = () => {
        return this._state;
    };

    setState = (newState: mainWindowState) => {
        this._state = newState;
    };

    getStartupPage = () => {
        return this._startupPage;
    };

    setStartupPage = (newPage: MainWindowStartupPage) => {
        this._startupPage = newPage;
    };

    getProfileEditPage = () => {
        return this._profileEditPage;
    };

    setProfileEditPage = (newPage: MainWindowProfileEditPage) => {
        this._profileEditPage = newPage;
    };

    getProfileRunPage = () => {
        return this._profileRunPage;
    };

    setProfileRunPage = (newPage: MainWindowProfileRunPage) => {
        this._profileRunPage = newPage;
    };

    getIpcManager = () => {
        return this._ipcManager;
    };

    getPrompt = () => {
        return this._prompt;
    }

    getWindowId = (): string => {
        return this._windowId;
    };

    getProcessId = () => {
        return this._processId;
    };

    setProcessId = (newId: string) => {
        this._processId = newId;
    };

    /**
     * get the main process mode: desktop or web
     */
    getMainProcessMode = (): type_MainProcessMode => {
        const userAgent = navigator.userAgent.toLowerCase();
        if (userAgent.indexOf(' electron/') > -1) {
            // electron.js based
            return "desktop"
        } else {
            // web based
            return "web"
        }
    }

    getWsOpenerPort = () => {
        return this._wsOpenerPort;
    };

    setWsOpenerPort = (newPort: number) => {
        this._wsOpenerPort = newPort;
    };

    getEnvDefault = () => {
        return this._envDefault;
    }

    setEnvDefault = (newEnv: Record<string, any>) => {
        this._envDefault = newEnv;
    }

    getEnvOs = () => {
        return this._envOs;
    }

    setEnvOs = (newEnv: Record<string, any>) => {
        this._envOs = newEnv;
    }

    getLogFileName = () => {
        return this._logFileName;
    }

    setLogFileName = (newName: string) => {
        this._logFileName = newName;
    }

    getSite = () => {
        return this._site;
    }

    setSite = (newSite: string) => {
        this._site = newSite;
    }
}


(window as any).MainWindowClientClass = MainWindowClient;
