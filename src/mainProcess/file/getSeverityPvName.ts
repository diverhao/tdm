/** The PV with the alarm severity of a PV. Local PVs have no alarms. */
export const getSeverityPvName = (pvName: string): string | undefined => {
    if (/^(loc|glb):\/\//.test(pvName)) {
        return undefined;
    } else if (pvName.startsWith("pva://")) {
        return `${pvName.replace(/(?<=^pva:\/\/[^/]+)\/.*$/, "")}/alarm.severity`;
    }
    return `${pvName.replace(/\.[A-Z]\w*\$?$/, "")}.SEVR`;
};
