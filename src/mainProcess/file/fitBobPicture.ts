import { v4 as uuidv4 } from "uuid";
import type { type_Media_tdl } from "../../common/types/type_widget_tdl";

type Rule = type_Media_tdl["rules"][number];
type Value = number | string;

/** Read the rotate(...deg) written by the picture converter, keeping fractional degrees. */
const angleOf = (transform: string) => parseFloat(transform.slice("rotate(".length)) % 180;

const dimension = (rule: Rule | undefined, original: number): Value => {
    const value = rule?.propertyValue;
    if (value === undefined) return original;
    // A picture in Phoebus has at least one pixel on each axis, also when a PV sets its size.
    return Number.isFinite(Number(value)) ? Math.max(1, Number(value)) : `max(1, ${value})`;
};

/** Dimensions before TDM rotates the picture around its center. */
function fit(width: number, height: number, angle: number): { width: number; height: number };
function fit(width: Value, height: Value, angle: number): { width: Value; height: Value };
function fit(width: Value, height: Value, angle: number) {
    // Use exact quarter turns. Even sin(pi) differs from zero enough to create a spurious height rule.
    if (angle === 0) return { width, height };
    if (Math.abs(angle) === 90) return { width: height, height: width };

    const cos = Math.abs(Math.cos(angle * Math.PI / 180));
    const sin = Math.abs(Math.sin(angle * Math.PI / 180));
    // A rotated box spans w*cos + h*sin horizontally and h*cos + w*sin vertically.
    // Divide both dimensions by the larger ratio of the span to the available space.
    if (typeof width === "number" && typeof height === "number") {
        const divisor = Math.max(1, cos + sin * Math.max(width / height, height / width));
        return { width: width / divisor, height: height / divisor };
    }
    const divisor = `max(1, ${cos} + ${sin} * max(${width} / ${height}, ${height} / ${width}))`;
    return { width: `${width} / ${divisor}`, height: `${height} / ${divisor}` };
}

const centered = (start: Value, size: Value, fitted: Value): Value => {
    if (size === fitted) return start;
    if (typeof size === "number" && typeof fitted === "number" && Number.isFinite(Number(start))) {
        return Number(start) + (size - fitted) / 2;
    }
    return `(${start}) + (${size} - ${fitted}) / 2`;
};

/**
 * Fit the picture after converting its rules. The fit depends on both dimensions and cannot be
 * extrapolated from the converter's two sample sizes. The generated expressions use ordinary TDM rules.
 */
export function fitBobPicture(style: type_Media_tdl["style"], rules: Rule[]): Rule[] {
    const angles = rules.filter(r => r.propertyName === "Angle");
    const angle = angleOf(style.transform);
    if (angle === 0 && !angles.length) return rules;

    const { width, height, left, top } = style;
    const initial = fit(width, height, angle);
    style.width = initial.width;
    style.height = initial.height;
    style.left += (width - initial.width) / 2;
    style.top += (height - initial.height) / 2;
    if (!rules.length) return rules;

    // At a fixed quarter turn the axes simply swap. Only the centering depends on both sizes.
    const swap = Math.abs(angle) === 90 && !angles.length;
    const result = rules.filter(r => !["Width", "Height", "X", "Y"].includes(r.propertyName));
    const add = (propertyName: string, value: Value, ...sources: (Rule | undefined)[]) => {
        const active = sources.filter(r => r !== undefined);
        if (!active.length) return;
        const conditions = [...new Set(active.map(r => r.boolExpression))];
        const boolExpression = conditions.length === 1 ? conditions[0] : conditions.map(c => `(${c})`).join(" and ");
        result.push({ propertyName, propertyValue: String(value), boolExpression, id: uuidv4() });
    };

    // Each axis can change independently. Emit each override alone, then their combination, so the
    // other axis still works when one PV is missing. The last applicable rule wins in TDM.
    const options = (name: string) => [undefined, ...rules.filter(r => r.propertyName === name)];
    const widths = options("Width"), heights = options("Height"), xs = options("X"), ys = options("Y");
    for (const rotation of [undefined, ...angles]) {
        const degrees = rotation?.propertyValue ? angleOf(rotation.propertyValue) : angle;
        for (const w of widths) {
            for (const h of heights) {
                const rawWidth = dimension(w, width), rawHeight = dimension(h, height);
                const fitted = fit(rawWidth, rawHeight, degrees);
                if (!swap || (h && !w)) add("Width", fitted.width, rotation, w, h);
                if (!swap || (w && !h)) add("Height", fitted.height, rotation, w, h);
                for (const x of xs) add("X", centered(x?.propertyValue ?? left, rawWidth, fitted.width), rotation, w, h, x);
                for (const y of ys) add("Y", centered(y?.propertyValue ?? top, rawHeight, fitted.height), rotation, w, h, y);
            }
        }
    }
    return result;
}
