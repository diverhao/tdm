/**
 * Whether a CA or PVA name stands for some elements of an array, for example `wf.VAL[2:5]` or `wf.VAL{"arr":{"s":2}}`. An IOC
 * uses this only to read: a value that is written replaces the whole array.
 *
 * The range comes behind the point before the field, and the way to a part of the PVA structure can follow, as in
 * `pva://wf.VAL[2:5]/value`. A record can have brackets in its own name, and an internal PV both: `loc://axis.pos[1]`
 * is one PV.
 */
export const isPartOfArray = (channelName: string): boolean => {
    return /^(?!\s*(?:loc|glb):)[^.]*\.\w*\$?(?:\[[-\d:]+\]\s*(?:\{.*\})?|\{.*["'{,\s]arr["']?\s*:.*\})\s*(?:\/[\w./]*)?\s*$/.test(channelName);
};
