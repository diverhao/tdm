export class FontsData_HelpWindow {
    static g_fonts: Record<string, Record<string, FontFace>> = {
        "Inter": {
            Regular: new FontFace("Inter", `url(resources/fonts/Inter/Inter-VariableFont_opsz.ttf)`, { style: "normal", weight: "normal" }),
            Thin: new FontFace("Inter", `url(resources/fonts/Inter/Inter-VariableFont_opsz.ttf)`, { style: "normal", weight: "300" }),
            Bolder: new FontFace("Inter", `url(resources/fonts/Inter/Inter-VariableFont_opsz.ttf)`, { style: "normal", weight: "500" }),
            Bold: new FontFace("Inter", `url(resources/fonts/Inter/Inter-VariableFont_opsz.ttf)`, { style: "normal", weight: "700" }),
            Italic: new FontFace("Inter", `url(resources/fonts/Inter/Inter-Italic-VariableFont_opsz,wght.ttf)`, { style: "italic", weight: "normal" }),
            ItalicBold: new FontFace("Inter", `url(resources/fonts/Inter/Inter-Italic-VariableFont_opsz,wght.ttf)`, { style: "italic", weight: "700" }),
        },
    };
}
