import type { AnyNode, Function as JSFunction, TokenType } from "acorn";
import { lazyAcorn } from "../../lazy/lazyLibraries";

export type type_seqRange = { start: number, end: number };

/** Only tokenize. The state-set declarations surrounding the JavaScript are not JavaScript themselves. */
export const seqLiteralsAndComments = (code: string): type_seqRange[] => {
    const { tokenizer, tokTypes } = lazyAcorn();
    const ranges: type_seqRange[] = [];
    let depth = 0;
    let start = 0;
    let previous: TokenType | undefined;
    const tokens = tokenizer(code, {
        ecmaVersion: "latest",
        onComment: (_block, _text, start, end) => {
            if (depth === 0) ranges.push({ start, end });
        },
    });
    for (const token of tokens) {
        if (token.type === tokTypes.backQuote) {
            // Before the closing backtick there is always a template token, even for an empty tail.
            if (previous === tokTypes.template || previous === tokTypes.invalidTemplate) {
                if (--depth === 0) ranges.push({ start, end: token.end });
            } else if (depth++ === 0) {
                start = token.start;
            }
        } else if (depth === 0 && (token.type === tokTypes.string || token.type === tokTypes.regexp)) {
            ranges.push({ start: token.start, end: token.end });
        }
        previous = token.type;
    }
    return ranges;
};

/**
 * Add calls to the user's code that tell for which state set it goes on. Everything else stays as it is written.
 *
 * - "await x" becomes "await wait(x)", so that code of a stopped run does not go on after any "await"
 * - in the code of a state set each function and each round of a "for await" begins with "enter()", because it can be called
 *   later, for example by a timer
 *
 * @returns the code, and the names of the two functions in it, which the user's code does not have
 */
export const prepareSeqCode = (code: string, isPreamble: boolean): { code: string, wait: string, enter: string } => {
    const findFreeName = (name: string): string => code.includes(name) ? findFreeName(name + "_") : name;
    const wait = findFreeName("__seqWait");
    const enter = findFreeName("__seqEnter");
    // the function in which the code runs, it decides whether "return" and "await" are allowed
    const prefix = "async function(){";
    const source = `${prefix}${code}\n}`;
    let tree: JSFunction;
    try {
        tree = lazyAcorn().parseExpressionAt(source, 0, { ecmaVersion: "latest", preserveParens: true }) as JSFunction;
    } catch {
        // the browser reports the same error in clearer words when it makes the function
        return { code, wait, enter };
    }

    const insertions: { at: number, text: string }[] = [];
    const insert = (at: number, text: string) => insertions.push({ at, text });
    const enterBody = (body: AnyNode) => {
        if (body.type !== "BlockStatement") {
            const isStatement = body.type.endsWith("Statement");
            insert(body.start, isStatement ? `{${enter}();` : `(${enter}(),`);
            insert(body.end, isStatement ? "}" : ")");
            return;
        }
        // "use strict" must stay in front
        const directives = body.body.filter(statement => statement.type === "ExpressionStatement" && statement.directive !== undefined);
        insert(directives.at(-1)?.end ?? body.start + 1, `;${enter}();`);
    };
    const visit = (node: AnyNode) => {
        if (node.type === "AwaitExpression") {
            insert(node.start + "await".length, ` ${wait}(`);
            insert(node.end, ")");
        } else if (!isPreamble && (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression"
            || (node.type === "ForOfStatement" && node.await))) {
            enterBody(node.body as AnyNode);
        }
        for (const child of Object.values(node).flat()) {
            if (child?.type) visit(child);
        }
    };
    visit(tree.body);

    let result = "";
    let position = prefix.length;
    for (const { at, text } of insertions.sort((a, b) => a.at - b.at)) {
        result += source.slice(position, at) + text;
        position = at;
    }
    return { code: result + source.slice(position, prefix.length + code.length), wait, enter };
};
