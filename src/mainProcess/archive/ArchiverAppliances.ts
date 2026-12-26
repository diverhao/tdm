import { ArchiverAppliance, normalizeRetrievalUrl } from "./ArchiverAppliance";

/**
 * The archiver appliances in a profile. They are independent: one that does not answer
 * must not delay the data of the others.
 */
export class ArchiverAppliances {
    private readonly _appliances: ArchiverAppliance[];

    constructor(retrievalUrls: string[]) {
        this._appliances = this.processUrls(retrievalUrls).map(url => new ArchiverAppliance(url));
    }

    getAppliances = () => {
        return this._appliances;
    }

    /**
     * Normalize the addresses, and remove the blank and repeated ones.
     */
    private processUrls = (urls: string[]) => {
        const normalizedUrls = urls.map(normalizeRetrievalUrl).filter(url => url !== "");
        return [...new Set(normalizedUrls)];
    }
}
