import { BobPropertyConverter } from "./BobPropertyConverter";
import { estimateTextWidth } from "./estimateTextWidth";
import { upgradeBobWidget } from "./upgradeBobWidget";
import { GroupHelper } from "./widgetConverters/Group/GroupHelper";

type type_bobJson = Record<string, any>;
type type_place = [x: number, y: number, width: number, height: number];

const createWidget = (type: string, place: type_place, properties: type_bobJson): type_bobJson => {
    const [x, y, width, height] = place.map((value) => [`${value}`]);
    return { "$": { type, version: "3.0.0" }, x, y, width, height, ...properties };
};

const namedColor = (name: string) => [{ color: [{ "$": { name } }] }];

/**
 * Convert a group with lines, a title or a background to one without them, and other widgets inside that look the same.
 *
 * The look of a group cannot be changed by a rule in TDM, but the other widgets can follow the visibility of the group.
 * The groups inside are converted, too, because they are hidden together with this one.
 */
export const splitBobGroup = (groupJson: type_bobJson): type_bobJson => {
    const children = (groupJson["widget"] ?? []).map((widgetJson: type_bobJson) => {
        const upgradedJson = upgradeBobWidget(widgetJson);
        return upgradedJson["$"]?.["type"] === "group" ? splitBobGroup(upgradedJson) : widgetJson;
    });
    const style = BobPropertyConverter.convertBobNum(groupJson["style"]);
    const isTransparent = BobPropertyConverter.convertBobBoolean(groupJson["transparent"], false);
    if (style === 3 && isTransparent) {
        return { ...groupJson, widget: children };
    }

    const width = BobPropertyConverter.convertBobNum(groupJson["width"], 300);
    const height = BobPropertyConverter.convertBobNum(groupJson["height"], 200);
    const { background_color = namedColor("Background"), foreground_color = namedColor("Text"), line_color = namedColor("Text"), font } = groupJson;
    const isOldGroup = GroupHelper.isBeforeVersion3(groupJson);
    // see GroupHelper for the colors of old groups
    const lineColor = isOldGroup ? groupJson["foreground_color"] ?? line_color : line_color;
    const titleColor = isOldGroup && style === 1 ? groupJson["background_color"] ?? foreground_color : foreground_color;
    const title = BobPropertyConverter.convertBobString(groupJson["name"]);
    const { fontSize } = BobPropertyConverter.convertBobFont(font);
    const titleHeight = GroupHelper.titleHeight(fontSize);
    const lineOffset = style === 0 ? Math.floor(titleHeight / 2) : 0;

    const look: type_bobJson[] = [];
    if (!isTransparent) {
        look.push(createWidget("rectangle", [0, 0, width, height], { line_width: ["0"], background_color }));
    }
    if (style !== 3) {
        const place: type_place = [lineOffset, lineOffset, width - 2 * lineOffset, height - 2 * lineOffset];
        look.push(createWidget("rectangle", place, { line_width: ["1"], line_color: lineColor, transparent: ["true"] }));
    }
    if (title !== "" && (style === 0 || style === 1)) {
        // the title in the line is as long as its text, which is only known when it is drawn
        const textWidth = Math.ceil(estimateTextWidth(title, fontSize));
        look.push(createWidget("label", style === 1 ? [0, 0, width, titleHeight + 1] : [titleHeight + 3, 0, textWidth, titleHeight], {
            text: [title], foreground_color: titleColor, background_color: style === 1 ? lineColor : background_color,
            transparent: ["false"], wrap_words: ["false"], vertical_alignment: ["1"], ...(font === undefined ? {} : { font }),
        }));
    }

    const [left, top] = [[titleHeight, titleHeight], [1, titleHeight + 1], [1, 1], [0, 0]][style] ?? [0, 0];
    const content = createWidget("group", [left, top, width - left, height - top], { style: ["3"], transparent: ["true"], widget: children });
    return { ...groupJson, style: ["3"], transparent: ["true"], widget: [...look, content] };
};
