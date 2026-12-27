// Runs one function component without a page: the hooks keep their state between two calls of render(), and the
// elements it returns can be searched. Components inside it are not run, only their props are visible.
const React = require("react");

function* elementsOf(node) {
    if (Array.isArray(node)) {
        for (const child of node) yield* elementsOf(child);
    } else if (React.isValidElement(node)) {
        yield node;
        yield* elementsOf(node.props.children);
    }
}

/**
 * @param t the test context, the hooks are restored at the end of the test
 * @param refs values of the refs in the order of the useRef calls, stand-ins for the page elements
 */
function mount(t, component, props = {}, refs = []) {
    const hooks = [];
    let index = 0, numRefs = 0, effects = [];
    const hook = create => hooks[index++] ??= create();
    const mock = (name, implementation) => {
        React[name].mock?.restore();
        t.mock.method(React, name, implementation);
    };
    mock("useState", initial => {
        const state = hook(() => ({ value: typeof initial === "function" ? initial() : initial }));
        return [state.value, value => state.value = typeof value === "function" ? value(state.value) : value];
    });
    mock("useRef", initial => hook(() => ({ current: refs[numRefs++] ?? initial })));
    for (const name of ["useEffect", "useLayoutEffect"]) {
        mock(name, (run, dependencies) => {
            const effect = hook(() => ({}));
            const isUnchanged = dependencies?.every((value, i) => Object.is(value, effect.dependencies?.[i]));
            if (effect.mounted && isUnchanged) return;
            Object.assign(effect, { mounted: true, dependencies, run });
            effects.push(effect);
        });
    }
    const cleanUp = effect => {
        effect.cleanUp?.();
        effect.cleanUp = undefined;
    };
    /** The component is taken out of the page, at the end of the test at the latest. */
    const unmount = () => hooks.forEach(cleanUp);
    t.after(unmount);
    const render = () => {
        index = 0;
        effects = [];
        const elements = [...elementsOf(component(props))];
        // as React does it: what the old effects have started ends before the new ones start
        effects.forEach(cleanUp);
        effects.forEach(effect => { effect.cleanUp = effect.run(); });
        return elements;
    };
    const find = (type, matches = () => true) => {
        const found = render().find(element => element.type === type && matches(element.props));
        if (!found) throw new Error(`no ${type} in the component`);
        return found.props;
    };
    /** Type a text into the input box of a form, as a user does. */
    const type = (text, matches) => find("input", matches).onChange({ target: { value: text }, preventDefault() {} });
    /** Press the enter key. Returns whether the page stays, because the browser reloads it if nobody prevents that. */
    const enter = (matches = () => true) => {
        const form = render().find(element => element.type === "form" && [...elementsOf(element)].some(({ type, props }) => type === "input" && matches(props)));
        let prevented = false;
        form.props.onSubmit({ preventDefault: () => prevented = true });
        return prevented;
    };
    return { render, unmount, find, type, enter, shown: matches => find("input", matches).value };
}

module.exports = { elementsOf, mount };
