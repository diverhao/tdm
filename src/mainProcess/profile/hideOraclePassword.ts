/**
 * Only the main process connects to the database. In web mode the profile is sent to the browser
 * of every visitor, who must not see the password.
 *
 * @param contents the contents of one profile, they are not changed
 *
 * @returns a copy of the contents with an empty password
 */
export const hideOraclePassword = (contents: Record<string, any>): Record<string, any> => {
    const result = structuredClone(contents);
    const password = result["Archive"]?.["Oracle database password"];
    if (password !== undefined) {
        password["value"] = "";
    }
    return result;
};
