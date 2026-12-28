/** The name of a profile as it looks on the start page: two names that only differ in their spaces look the same. */
export const getShownProfileName = (name: string): string => name.trim().replace(/\s+/g, " ");
