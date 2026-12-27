/** The same edge can be a little brighter in another window. */
const isSameColor = (a, b, i) => Math.abs(a[i] - b[i]) < 60 && Math.abs(a[i + 1] - b[i + 1]) < 60 && Math.abs(a[i + 2] - b[i + 2]) < 60;

/**
 * Compare what two windows show.
 *
 * @param first, second Electron.NativeImage
 * @param pageWidth, pageHeight size of the page. The pictures have the pixels of the screen, everything else is in those of the page.
 * @param ignore places [left, top, width, height] that are not compared
 * @returns the number of pixels with another color and the box around them, or -1 if the pictures cannot be compared
 */
function comparePictures(first, second, { pageWidth, pageHeight, ignore = [] }) {
    const { width, height } = first.getSize(), other = second.getSize();
    if (first.isEmpty() || second.isEmpty()) return { different: -1, reason: "there is no picture", width, height, other };
    const [a, b] = [first.toBitmap(), second.toBitmap()];
    if (width !== other.width || height !== other.height || a.length !== b.length) return { different: -1, reason: "another size", width, height, other };
    if (a.equals(b)) return { different: 0, width, height };
    const scale = Math.sqrt(a.length / 4 / (pageWidth * pageHeight)), columns = Math.round(pageWidth * scale);
    const isIgnored = (x, y) => ignore.some(([left, top, w, h]) => x >= left * scale && x < (left + w) * scale && y >= top * scale && y < (top + h) * scale);
    let different = 0;
    const box = [Infinity, Infinity, -1, -1];
    for (let i = 0; i < a.length; i += 4) {
        if (isSameColor(a, b, i)) continue;
        const x = i / 4 % columns, y = Math.floor(i / 4 / columns);
        if (isIgnored(x, y)) continue;
        different++;
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    return { different, width, height, box: box.map(value => Math.round(value / scale)) };
}

module.exports = { comparePictures };
