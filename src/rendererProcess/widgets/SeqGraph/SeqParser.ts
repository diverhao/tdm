import type { Parser } from "pegjs";
import { lazyPegjs } from "../../lazy/lazyLibraries";
import { seqLiteralsAndComments, type type_seqRange } from "./SeqJavaScript";

type type_seqBlock = { action: string };
/** nextState is null if the program ends, only in emulation mode */
type type_seqCondition = { booleanCondition: string, action: string, nextState: string | null };
export type type_seqStateData = {
    name: string,
    declaration: type_seqRange,
    entryBlocks: type_seqBlock[],
    conditions: type_seqCondition[],
    exitBlocks: type_seqBlock[],
};
export type type_seqStateSetData = { name: string, states: type_seqStateData[] };

/**
 * The grammar for the state sets. The preamble, the comments and the text of all literals are taken out before,
 * so every bracket and brace belongs to the structure. options.restore() puts the literals back.
 *
 * In emulation mode, statements that are not part of the state logic are skipped, for example the
 * variable definitions and the exit block of an SNL program, and "exit" can stand in the place of the next state.
 */
const createGrammar = (emulationMode: boolean) => {
    const skippedStatement = emulationMode ? "/ skipStatement" : "";
    const skippedExitBlock = emulationMode ? "/ skipExitBlock" : "";
    const endOfProgram = emulationMode ? "/ end_of_program" : "";
    return `
{
    const pick = (entries, type) => entries.filter(entry => entry.type === type).map(entry => entry.value);
}

// ----------------------- start ------------------------

start
    = entries:(_ entry:(state_set ${skippedExitBlock} ${skippedStatement}) { return entry; })+ _ EOF {
        return pick(entries, "state_set");
    }

// ----------- state set -----------------------

state_set
    = "ss" __ name:variable_name _ "{" entries:(_ entry:(state ${skippedStatement}) { return entry; })* _ "}" {
        return { type: "state_set", value: { name: name, states: pick(entries, "state") } };
    }

// -------------- state ------------------------

state
    = header:state_header entries:(_ entry:state_entry { return entry; })* _ "}" {
        return {
            type: "state",
            value: {
                name: header.name,
                declaration: header.declaration,
                entryBlocks: pick(entries, "entry_block"),
                conditions: pick(entries, "condition"),
                exitBlocks: pick(entries, "exit_block"),
            },
        };
    }

state_header
    = "state" __ name:variable_name _ "{" {
        return { name, declaration: options.declaration(location().start.offset, location().end.offset) };
    }

state_entry
    = condition
    / "exit" _ action:balanced_braces_content { return { type: "exit_block", value: { action: options.restore(action) } }; }
    / "entry" _ action:balanced_braces_content { return { type: "entry_block", value: { action: options.restore(action) } }; }
    / option
    ${skippedStatement}

// such as "option -t;", it is accepted but has no effect
option
    = "option" _ [+-] [a-zA-Z]+ _ ";" { return { type: "option" }; }

// ---------------- condition ---------------------------

condition
    = "when" _ booleanCondition:balanced_brackets _ action:balanced_braces_content _ nextState:(next_state ${endOfProgram}) {
        return {
            type: "condition",
            value: {
                booleanCondition: options.restore(booleanCondition),
                action: options.restore(action),
                nextState: nextState,
            },
        };
    }

next_state
    = "state" __ name:variable_name { return name; }

end_of_program
    = "exit" ![a-zA-Z0-9_] { return null; }

// ------------- helpers -----------------------

_ "whitespace"
    = [ \\t\\r\\n]*

__ "whitespace"
    = [ \\t\\r\\n]+

variable_name
    = $[a-zA-Z0-9_]+

EOF
    = !.

balanced_braces_content
    = "{" _ content:brace_content _ "}" { return content; }

balanced_braces
    = content:balanced_braces_content { return "{" + content + "}"; }

brace_content
    = parts:(balanced_braces / [^{}])* { return parts.join(""); }

balanced_brackets
    = "(" _ content:bracket_content _ ")" { return "(" + content + ")"; }

bracket_content
    = parts:(balanced_brackets / [^()])* { return parts.join(""); }

skipStatement
    = (!keyword [a-zA-Z0-9_]+ / [^a-zA-Z0-9_{}])+ { return { type: "skip" }; }

skipExitBlock
    = "exit" _ balanced_braces { return { type: "skip" }; }

keyword
    = ("state" / "ss" / "when" / "entry" / "exit") ![a-zA-Z0-9_]
`;
};

const parsers = new Map<boolean, Parser>();

/** Generating a parser takes longer than parsing a program with it, so it is done once for each mode. */
const getParser = (emulationMode: boolean): Parser => {
    let parser = parsers.get(emulationMode);
    if (parser === undefined) {
        parser = lazyPegjs().generate(createGrammar(emulationMode));
        parsers.set(emulationMode, parser);
    }
    return parser;
};

/** SNL can contain preprocessor directives and other text that a JavaScript tokenizer rejects. */
const snlLiteralOrComment = /"(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*'|`(?:\\[^]|[^`\\])*`|\/\*[^]*?\*\/|\/\/.*|(?<=(?:[(\[{=,:;!&|?]|=>|\breturn)\s*)\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//g;

type type_replacement = type_seqRange & { text: string };
type type_macros = readonly (readonly [string, string])[];

/** Map a declaration back to the editor, even after substituting macros and removing comments and literals. */
const substitute = (input: string, replacements: type_replacement[]) => {
    let text = "";
    let last = 0;
    const shifts = [{ at: 0, delta: 0 }];
    for (const { start, end, text: replacement } of replacements) {
        text += input.slice(last, start) + replacement;
        last = end;
        shifts.push({ at: text.length, delta: end - text.length });
    }
    const originalPosition = (position: number) => {
        let low = 0;
        let high = shifts.length;
        while (low + 1 < high) {
            const mid = Math.floor((low + high) / 2);
            if (shifts[mid].at <= position) low = mid;
            else high = mid;
        }
        return position + shifts[low].delta;
    };
    return { text: text + input.slice(last), originalPosition };
};

/** Expand the sequencer's {NAME} syntax. Leave JavaScript template interpolations untouched. */
export const replaceSeqMacros = (code: string, macros: type_macros) => {
    const replacements: type_replacement[] = [];
    if (macros.length > 0) {
        for (const match of code.matchAll(/(?<!\$)\{([^{}]+)\}/g)) {
            const macro = macros.find(([name]) => name === match[1]);
            if (macro) replacements.push({ start: match.index, end: match.index + match[0].length, text: macro[1] });
        }
    }
    return substitute(code, replacements);
};

/** Remove the comments, and replace each literal by a number: its text can look like code or like a comment. */
export const takeOutLiterals = (code: string) => {
    let ranges: type_seqRange[];
    try {
        ranges = seqLiteralsAndComments(code);
    } catch {
        ranges = Array.from(code.matchAll(snlLiteralOrComment), match => ({ start: match.index, end: match.index + match[0].length }));
    }
    const literals: string[] = [];
    const replacements = ranges.map(({ start, end }) => {
        const match = code.slice(start, end);
        const text = match.startsWith("//") ? "" : match.startsWith("/*") ? " " : `\0${literals.push(match) - 1}\0`;
        return { start, end, text };
    });
    const { text, originalPosition } = substitute(code, replacements);
    return {
        structure: text,
        originalPosition,
        restore: (text: string) => text.replace(/\0(\d+)\0/g, (_, index) => literals[Number(index)]),
    };
};

/** @throws if the state sets have a syntax error */
export const parseSeq = (input: string, emulationMode: boolean, macros: type_macros = []): { preamble: string, stateSets: type_seqStateSetData[] } => {
    const expanded = replaceSeqMacros(input, macros);
    const { structure, restore, originalPosition } = takeOutLiterals(expanded.text);
    // the preamble is everything before the first state set
    const preambleLength = /\bss\s+\w+\s*\{/.exec(structure)?.index ?? structure.length;
    const stateSetsCode = structure.slice(preambleLength);
    const position = (at: number) => expanded.originalPosition(originalPosition(preambleLength + at));
    const declaration = (start: number, end: number) => ({ start: position(start), end: position(end - 1) + 1 });
    return {
        preamble: restore(structure.slice(0, preambleLength)),
        stateSets: stateSetsCode === "" ? [] : getParser(emulationMode).parse(stateSetsCode, { restore, declaration }),
    };
}
