import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { FileReader } from "../../file/FileReader";
import { isRefusal } from "../../file/fileAccess";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

export class DisplayWindowEmbeddedDisplay {
    private readonly _displayWindowAgent: DisplayWindowAgent;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    handleReadEmbeddedDisplayTdl = async (data: IpcDispWinToMainProc["read-embedded-display-tdl"]) => {
        const { displayWindowId, widgetKey, requestNumber, tdlFileName, currentTdlFolder, macros } = data;
        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        const displayWindowAgent = this.getDisplayWindowAgent();

        // sent without a TDL if the file cannot be read
        const reply = { displayWindowId, widgetKey, requestNumber, tdlFileName, macros };

        try {
            const tdlResult = await FileReader.readTdlFile(tdlFileName, selectedProfile, currentTdlFolder, false, [], macros);
            if (tdlResult === undefined) {
                throw new Error("The file was not found, or it is not a display file.");
            }
            displayWindowAgent.sendFromMainProcess("read-embedded-display-tdl-reply", {
                ...reply,
                tdl: tdlResult["tdl"],
                fullTdlFileName: tdlResult["fullTdlFileName"],
            });
        } catch (e) {
            Log.error(`Cannot read file ${tdlFileName}`, e);
            if (isRefusal(e)) {
                // the widget only shows that the file cannot be loaded
                displayWindowAgent.showError([e.message]);
            }
            displayWindowAgent.sendFromMainProcess("read-embedded-display-tdl-reply", reply);
        }
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

    private getWindowAgentsManager = () => {
        return this.getDisplayWindowAgent().getWindowAgentsManager();
    };

    private getMainProcess = () => {
        return this.getWindowAgentsManager().getMainProcess();
    };
}
