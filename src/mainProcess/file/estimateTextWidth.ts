const narrowCharacters = /[ijltfrI.,:;'|!()[\]/ -]/;
const wideCharacters = /[A-Zmw%@]/;

/** About how wide a text is in a sans-serif font, a few percent too much for most texts. The main process cannot measure it. */
export const estimateTextWidth = (text: string, fontSize: number): number => {
    const widths = [...text].map((character) => (narrowCharacters.test(character) ? 0.3 : wideCharacters.test(character) ? 0.72 : 0.56));
    return fontSize * widths.reduce((sum, width) => sum + width, 0);
};
