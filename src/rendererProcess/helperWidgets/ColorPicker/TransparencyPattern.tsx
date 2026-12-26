import * as React from "react";

const patternStyle = `.opacity-style-bg2 { background: repeating-conic-gradient(#c0c0c0 0% 25%, transparent 0% 50%) 50% / 20px 20px}`;

/** The grey and white squares behind a color, they are visible when the color is transparent. */
export const TransparencyPattern = ({ style }: { style: React.CSSProperties }) => {
    return (
        <div style={style} className={"opacity-style-bg2"}>
            <style>{patternStyle}</style>
        </div>
    );
};
