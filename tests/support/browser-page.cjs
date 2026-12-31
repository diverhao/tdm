// A page on which React really draws the components of a window. The elements have their attributes and handlers, but no
// look, and all of them have the same size. A test finds them as a user does, by their text, and uses them with the mouse
// and the keyboard.
const React = require("react");
// React looks at the page when it is loaded, so the stand-in must be there before
const { fire } = require("./renderer.cjs");
const ReactDOM = require("react-dom/client");

class PageText {
    nodeType = 3;
    nodeName = "#text";
    parentNode = null;
    constructor(text) {
        this.nodeValue = text;
        this.ownerDocument = document;
    }
    get textContent() { return this.nodeValue; }
}

// some components ask if an element is an HTMLElement
class PageElement extends HTMLElement {
    nodeType = 1;
    id = "";
    childNodes = [];
    parentNode = null;
    namespaceURI = "http://www.w3.org/1999/xhtml";
    style = { setProperty(name, value) { this[name] = value; } };
    attributes = {};
    listeners = [];
    scrollTop = 0;
    scrollLeft = 0;
    // every element has room for 1000 pixels, and what is in there does not need more
    clientWidth = 1000;
    clientHeight = 1000;
    scrollWidth = 1000;
    scrollHeight = 1000;
    offsetTop = 0;
    offsetLeft = 0;
    constructor(name) {
        super();
        Object.assign(this, { nodeName: name.toUpperCase(), tagName: name.toUpperCase(), localName: name, ownerDocument: document });
        if (name === "input" || name === "textarea") Object.assign(this, { value: "", defaultValue: "", type: name === "input" ? "text" : name, selectionStart: 0, selectionEnd: 0 });
    }
    get firstChild() { return this.childNodes[0] ?? null; }
    get lastChild() { return this.childNodes.at(-1) ?? null; }
    get offsetParent() { return this.parentNode; }
    get parentElement() { return this.parentNode; }
    get offsetWidth() { return isShown(this) ? 1000 : 0; }
    get offsetHeight() { return isShown(this) ? 1000 : 0; }
    /** The input boxes of a form */
    get elements() { return [...descendants(this)].filter(node => node.localName === "input"); }
    get textContent() { return this.childNodes.map(node => node.textContent).join(""); }
    set textContent(text) {
        for (const node of this.childNodes) node.parentNode = null;
        this.childNodes = [];
        if (text !== "") this.appendChild(new PageText(text));
    }
    setAttribute(name, value) {
        this.attributes[name.toLowerCase()] = `${value}`;
        if (name === "id") this.id = `${value}`;
    }
    removeAttribute(name) { delete this.attributes[name.toLowerCase()]; }
    getAttribute(name) { return this.attributes[name.toLowerCase()] ?? null; }
    hasAttribute(name) { return name.toLowerCase() in this.attributes; }
    get readOnly() { return this.hasAttribute("readonly"); }
    get disabled() { return this.hasAttribute("disabled"); }
    appendChild(node) { return this.insertBefore(node, null); }
    insertBefore(node, next) {
        node.parentNode?.removeChild(node);
        this.childNodes.splice(next === null ? this.childNodes.length : this.childNodes.indexOf(next), 0, node);
        node.parentNode = this;
        return node;
    }
    removeChild(node) {
        const index = this.childNodes.indexOf(node);
        if (index === -1) throw new Error("not a child of this element");
        this.childNodes.splice(index, 1);
        node.parentNode = null;
        return node;
    }
    remove() { this.parentNode?.removeChild(this); }
    contains(node) {
        while (node && node !== this) node = node.parentNode;
        return node === this;
    }
    addEventListener(type, listener, options) { this.listeners.push({ type, listener, capture: options === true || options?.capture === true }); }
    removeEventListener(type, listener) { this.listeners = this.listeners.filter(entry => entry.type !== type || entry.listener !== listener); }
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 }; }
    focus() { moveFocus(this); }
    blur() { if (document.activeElement === this) moveFocus(null); }
    select() { Object.assign(this, { selectionStart: 0, selectionEnd: this.value.length }); }
    click() { dispatch(this, "click"); }
    /** React looks for the other radio buttons of a group, other code for the names of elements or [attributes]. */
    querySelectorAll(selector) {
        const name = /^input\[name="(.*)"\]\[type="radio"\]$/.exec(selector)?.[1];
        if (name !== undefined) return this.elements.filter(node => node.type === "radio" && node.name === name);
        const parts = selector.split(/, */);
        return [...descendants(this)].filter(node => node.nodeType === 1
            && parts.some(part => part.startsWith("[") ? node.hasAttribute(part.slice(1, -1)) : part === node.localName));
    }
    /** There is nothing to draw on. */
    getContext() { return null; }
}

class PageTextArea extends PageElement {
    get defaultValue() { return this.textContent; }
    set defaultValue(text) { this.textContent = text; }
}

class PageSelect extends PageElement {
    get options() { return [...descendants(this)].filter(node => node.localName === "option"); }
    /** The text of the chosen option, a browser takes the first one if there is no other */
    get value() { return (this.options.find(option => option.selected) ?? this.options[0])?.value ?? ""; }
    set value(value) { for (const option of this.options) option.selected = option.value === value; }
}

class PageOption extends PageElement {
    isSelected = false;
    get value() { return this.getAttribute("value") ?? this.textContent; }
    get selected() { return this.isSelected; }
    set selected(isSelected) {
        if (isSelected) for (const option of around(this, "select")?.options ?? []) option.isSelected = false;
        this.isSelected = isSelected;
    }
}

const elementClasses = { textarea: PageTextArea, select: PageSelect, option: PageOption };
const createElement = name => new (elementClasses[name] ?? PageElement)(name);

function* descendants(node) {
    for (const child of node.childNodes ?? []) {
        yield child;
        yield* descendants(child);
    }
}

const isShown = node => {
    for (; node; node = node.parentNode) if (node.style?.display === "none") return false;
    return true;
};

/** The element or the nearest one around it that is one of these types */
const around = (node, ...names) => {
    while (node && !names.includes(node.localName)) node = node.parentNode;
    return node ?? undefined;
};

const clean = text => text.replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim();

let documentListeners = [];

/** Send an event through the page and then to the window. Returns false if the page prevented what the browser does. */
function dispatch(target, type, properties = {}) {
    let isStopped = false;
    const event = {
        type, target, bubbles: true, cancelable: true, timeStamp: Date.now(), button: 0, buttons: 0, clientX: 0, clientY: 0, relatedTarget: null,
        ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, getModifierState: () => false,
        defaultPrevented: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() { isStopped = true; },
        stopImmediatePropagation() { isStopped = event.isStoppedAtOnce = true; },
        ...properties,
    };
    const path = [];
    for (let node = target; node; node = node.parentNode) path.push(node);
    const run = (node, isCapture) => {
        for (const { listener } of node.listeners.filter(entry => entry.type === type && entry.capture === isCapture)) {
            if (!isStopped) listener.call(node, event);
        }
    };
    fire(type, event, "capture");
    for (const node of path.toReversed()) run(node, true);
    for (const node of path) run(node, false);
    if (!isStopped) {
        for (const { listener } of documentListeners.filter(entry => entry.type === type)) listener(event);
        fire(type, event, "bubble");
    }
    return !event.defaultPrevented;
}

function moveFocus(element) {
    const previous = document.activeElement;
    if (previous === element) return;
    document.activeElement = element;
    if (previous) dispatch(previous, "focusout", { relatedTarget: element });
    if (element) dispatch(element, "focusin", { relatedTarget: previous });
}

/** What went wrong while the page was drawn. A widget shows an error message then, but a test must not go on. */
let drawErrors = [];

/** Do something that changes the page, and draw it. */
function act(change) {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    try {
        let result;
        React.act(() => { result = change(); });
        return result;
    } finally {
        globalThis.IS_REACT_ACT_ENVIRONMENT = false;
        const [error] = drawErrors.splice(0);
        if (error !== undefined) throw error;
    }
}

/**
 * Replace the stand-in of renderer.cjs by an empty page, until the end of the test.
 *
 * @param t the test context
 * @param isDesktop whether the page is in a window of TDM, otherwise it is in a web browser
 */
function createPage(t, isDesktop = true) {
    const original = { ...document };
    const { navigator, addEventListener } = globalThis;
    const windowListeners = [];
    /** The texts that were copied to the clipboard */
    const copied = [];
    documentListeners = [];
    drawErrors = [];
    for (const name of ["HTMLIFrameElement", "HTMLTextAreaElement", "SVGElement", "MouseEvent"]) globalThis[name] ??= class {};
    globalThis.getSelection ??= () => ({ rangeCount: 0, anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0, toString: () => "", removeAllRanges() {} });
    globalThis.addEventListener = (type, listener, options) => {
        windowListeners.push([type, listener, options]);
        addEventListener(type, listener, options);
    };
    Object.assign(document, {
        nodeType: 9, nodeName: "#document", compatMode: "CSS1Compat", defaultView: globalThis, activeElement: null, hasFocus: () => true, createElement,
        createElementNS: (namespaceURI, name) => Object.assign(createElement(name), { namespaceURI }),
        createTextNode: text => new PageText(text),
        getElementById: id => [...descendants(document.body)].find(node => id !== "" && node.id === id) ?? null,
        // only the elements of a list of types, for example "img, a"
        querySelectorAll: selector => [...descendants(document.body)].filter(node => selector.split(/, */).includes(node.localName)),
        addEventListener: (type, listener) => { documentListeners.push({ type, listener }); },
        removeEventListener: (type, listener) => { documentListeners = documentListeners.filter(entry => entry.type !== type || entry.listener !== listener); },
    });
    document.head = createElement("head");
    document.body = createElement("body");
    document.body.appendChild(createElement("div")).id = "root";
    Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
            userAgent: isDesktop ? "Chrome/1.0 Electron/1.0" : "Chrome/1.0", platform: "Linux",
            clipboard: { writeText: async text => { copied.push(text); }, readText: async () => copied.at(-1) ?? "", read: async () => [] },
        },
    });

    // React warns about rows without a <tbody>, a browser shows them all the same
    const { error } = console;
    t.mock.method(console, "error", (...args) => { if (!/^In HTML|^<%s> cannot contain|^%s cannot contain/.test(args[0])) error(...args); });

    const reactRoots = [];
    const { createRoot } = ReactDOM;
    t.mock.method(ReactDOM, "createRoot", element => {
        const reactRoot = createRoot(element, { onCaughtError: error => drawErrors.push(error) });
        reactRoots.push(reactRoot);
        return reactRoot;
    });
    t.after(() => {
        for (const reactRoot of reactRoots) act(() => reactRoot.unmount());
        for (const listener of windowListeners) globalThis.removeEventListener(...listener);
        globalThis.addEventListener = addEventListener;
        for (const name of Object.keys(document)) if (!(name in original)) delete document[name];
        Object.assign(document, original);
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: navigator });
    });

    // ------------- what the user sees -------------

    /** The elements of this type, in the order of the page */
    const all = (name = "*", from = document.body) => [...descendants(from)].filter(node => node.nodeType === 1 && (name === "*" || node.localName === name));
    /** The innermost elements that are shown and have exactly this text */
    const withText = (text, from) => {
        const found = all("*", from).filter(node => isShown(node) && clean(node.textContent) === text);
        return found.filter(node => !found.some(other => other !== node && other.parentNode === node));
    };
    const need = (found, what) => {
        if (found === undefined) throw new Error(`there is no ${what} on the page: ${text()}`);
        return found;
    };
    const find = (target, from) => typeof target === "string" ? need(withText(target, from)[0], `"${target}"`) : target;
    /** The text of the page or of a part of it, without what is not shown and without the entries of menus */
    const text = (from = document.body) => {
        const read = node => node.nodeType === 3 ? node.nodeValue
            : node.style.display === "none" || node.localName === "option" || node.localName === "style" ? ""
                : node.childNodes.map(read).join(node.localName === "tr" ? " " : "");
        return clean(read(from));
    };

    // ------------- what the user does -------------

    /** Push and release a mouse button. The browser moves the focus if the page does not prevent it. */
    const pressMouse = (target, properties) => {
        if (dispatch(target, "mousedown", { buttons: 1, ...properties })) moveFocus(around(target, "input", "textarea", "select") ?? null);
        dispatch(target, "mouseup", properties);
    };
    const click = (target, properties = {}) => {
        const element = find(target);
        act(() => {
            pressMouse(element, properties);
            if (properties.button === 2) return;
            if (element.localName === "input" && element.type === "checkbox") element.checked = !element.checked;
            dispatch(element, properties.button === 1 ? "auxclick" : "click", properties);
        });
    };
    /** Replace the text of an input, without the Enter key */
    const type = (input, newText) => {
        act(() => moveFocus(input));
        act(() => {
            input.value = newText;
            dispatch(input, "input");
        });
    };
    /** Press a key in the element that has the focus. Returns false if the page prevented what the browser does. */
    const press = (key, properties = {}, target = document.activeElement ?? document.body) => {
        const isAllowed = act(() => dispatch(target, "keydown", { key, ...properties }));
        const form = around(target, "form");
        if (isAllowed && key === "Enter" && target.localName === "input" && form && act(() => dispatch(form, "submit"))) {
            throw new Error("the Enter key loads the window again");
        }
        return isAllowed;
    };
    /** Choose an entry of a menu or a drop-down list */
    const choose = (select, entry) => {
        const option = need(select.options.find(option => option.textContent === entry), `entry "${entry}"`);
        act(() => {
            select.value = option.value;
            dispatch(select, "change");
        });
    };

    return {
        act, all, text, withText, find, copied, click, type, press, choose,
        /** Wait until promises are answered and what they change is drawn */
        async settle() {
            for (let i = 0; i < 4; i++) await new Promise(setImmediate);
        },
        has: (text, from) => withText(text, from).length > 0,
        /** The menus and lists that have this entry */
        menusWith: (entry, from) => all("select", from).filter(select => select.options.some(option => option.textContent === entry)),
        /** The input beside or below a label */
        inputOf(label) {
            let node = find(label), input;
            while (node && !input) {
                [input] = [...all("input", node), ...all("textarea", node)];
                node = node.parentNode;
            }
            return need(input, `input for "${label}"`);
        },
        around: (target, name) => need(around(find(target), name), `${name} around it`),
        doubleClick(target) {
            click(target);
            click(target);
            act(() => dispatch(find(target), "dblclick"));
        },
        enter(input, newText) {
            type(input, newText);
            press("Enter");
        },
        focus: input => act(() => moveFocus(input)),
        /** Take the focus away from the input */
        leave: () => act(() => moveFocus(null)),
        /** Any other event, for example "drop" */
        send: (target, type, properties) => act(() => dispatch(find(target), type, properties)),
    };
}

/** Draw an element on an empty page. */
function openPage(t, element) {
    const page = createPage(t);
    const reactRoot = ReactDOM.createRoot(document.getElementById("root"));
    act(() => reactRoot.render(element));
    return page;
}

module.exports = { createPage, openPage, act };
