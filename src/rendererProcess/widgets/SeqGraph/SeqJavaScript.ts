import type { AnyNode, CallExpression, Function as JSFunction, Identifier, Pattern, TokenType } from "acorn";

// The renderer pays for the JavaScript parser only when a sequence is built.
const acorn = () => require("acorn") as typeof import("acorn");

export type type_seqRange = { start: number, end: number };

/** Only tokenize. The state-set declarations surrounding the JavaScript are not JavaScript themselves. */
export const seqLiteralsAndComments = (code: string): type_seqRange[] => {
    const { tokenizer, tokTypes } = acorn();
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

/** Names declared by a parameter or variable, even in a destructuring or a default. */
const declaredNames = (pattern: Pattern, names: Set<string>) => {
    switch (pattern.type) {
        case "Identifier": names.add(pattern.name); break;
        case "RestElement": declaredNames(pattern.argument, names); break;
        case "AssignmentPattern": declaredNames(pattern.left, names); break;
        case "ArrayPattern": pattern.elements.forEach(item => { if (item) declaredNames(item, names); }); break;
        case "ObjectPattern": pattern.properties.forEach(item => declaredNames(item.type === "Property" ? item.value : item, names)); break;
    }
};

/** Ordinary arguments stay untouched. Only the callback positions need the current caller later. */
const deferredCallbacks = ({ callee, arguments: args }: CallExpression) => {
    const method = callee.type === "MemberExpression" && !callee.computed ? callee.property : callee;
    if (method.type !== "Identifier") return [];
    switch (method.name) {
        case "then": return args.slice(0, 2);
        case "addEventListener": case "removeEventListener": return args.slice(1, 2);
        case "setTimeout": case "setInterval": case "queueMicrotask": case "requestAnimationFrame":
        case "catch": case "finally": return args.slice(0, 1);
        default: return [];
    }
};

/**
 * Leave await in place and guard just its operand. Each preamble function takes a local copy of the
 * calling state's operations as it starts. Nested closures, timers and native async loops keep that copy
 * without restoring a shared caller in a later microtask. No preamble code is re-run on Run.
 */
export const prepareSeqCode = (code: string, preamble: boolean) => {
    let wait = "__seqWait";
    let capture = "__seqCapture";
    while (code.includes(wait)) wait += "_";
    while (code.includes(capture)) capture += "_";
    const bind = capture + "Local";
    if (!preamble && !code.includes("await")) return { code, wait, capture, bind };
    // Match the function context in which user code actually runs, including return, await and new.target.
    const prefix = "async function(){";
    const source = prefix + code + "\n}";
    const tree = acorn().parseExpressionAt(source, 0, { ecmaVersion: "latest", preserveParens: true }) as JSFunction;
    const insertions: { at: number, text: string }[] = [];
    const functions: { fn: JSFunction, locals: Set<string> }[] = [];
    const calls: { id: Identifier, locals: Set<string> }[] = [];
    const outer = new Set<string>();
    const visit = (node: AnyNode, depth: number, locals: Set<string>) => {
        if (node.type === "AwaitExpression") {
            insertions.push({ at: node.start + "await".length, text: " " + wait + "(" }, { at: node.end, text: ")" });
        }
        if (preamble && depth > 0 && node.type === "CallExpression") {
            if (node.callee.type === "Identifier") calls.push({ id: node.callee, locals });
            for (const arg of deferredCallbacks(node)) {
                if (arg.type === "Identifier") calls.push({ id: arg, locals });
            }
        }
        // Preserve names that the program declares itself, including parameters and destructuring.
        if (node.type === "VariableDeclarator") declaredNames(node.id, locals);
        if ((node.type === "ClassDeclaration" || node.type === "FunctionDeclaration") && node.id) locals.add(node.id.name);
        if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") {
            locals = new Set<string>();
            node.params.forEach(param => declaredNames(param, locals));
            if (node.id) locals.add(node.id.name);
            if (preamble && depth === 0) functions.push({ fn: node, locals });
            depth++;
        }
        for (const child of Object.values(node)) {
            if (Array.isArray(child)) {
                for (const item of child) if (item?.type) visit(item, depth, locals);
            } else if (child?.type) {
                visit(child, depth, locals);
            }
        }
    };
    visit(tree.body, 0, outer);
    // Bare functions and callbacks declared in the preamble do not go through the state's global.
    for (const { id, locals } of calls) {
        if (outer.has(id.name) && !locals.has(id.name)) {
            insertions.push({ at: id.start, text: bind + "(" }, { at: id.end, text: ")" });
        }
    }
    for (const { fn, locals } of functions) {
        const names = ["connect", "caput", "global", "value_is_changed", "delay", "print", wait, bind].filter(name => !outer.has(name) && !locals.has(name));
        const bindings = "let {" + names.join(",") + "}=" + capture + "();";
        if (fn.body.type === "BlockStatement") {
            let at = fn.body.start + 1;
            for (const statement of fn.body.body) {
                if (statement.type !== "ExpressionStatement" || !statement.directive) break;
                at = statement.end;
            }
            insertions.push({ at, text: ";" + bindings });
        } else {
            // Concise arrows may have a parenthesised object or sequence as the result.
            insertions.unshift({ at: fn.body.start, text: "{" + bindings + "return " });
            insertions.push({ at: fn.body.end, text: ";}" });
        }
    }
    let guarded = "";
    let pos = prefix.length;
    for (const { at, text } of insertions.sort((a, b) => a.at - b.at)) {
        guarded += source.slice(pos, at) + text;
        pos = at;
    }
    return { code: guarded + source.slice(pos, prefix.length + code.length), wait, capture, bind };
};
