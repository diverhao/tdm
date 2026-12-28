// The page of the main window that edits one profile
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openMainWindow } = require("./support/browser-window.cjs");

const id = "0b1c2d3e-0000-4000-8000-000000000000";
const property = (value, more) => ({ DESCRIPTION: "", value, ...more });
const lab = () => ({
    [`DESCRIPTION_${id}`]: "Settings of the lab",
    Name: property("one", { DESCRIPTION: "The name of the lab" }),
    Mode: property("ON", { choices: ["ON", "OFF"] }),
    Paths: property(["/a", "/b", "/c"]),
    Aliases: property([["k1", "v1"], ["k2", "v2"]], { type: "[string,string][]" }),
});

/** The main window while the profile "Ops" is being edited */
function edit(t, categories = { Lab: lab(), Other: {} }, options) {
    const window = openMainWindow(t, { "For All Profiles": {}, Ops: categories, Test: {} }, options);
    const { page, take, client } = window;
    page.choose(page.menusWith("Edit")[0], "Edit");
    // the box around a property has its title and its value
    const frame = name => page.withText(name).at(-1).parentNode.parentNode.parentNode;
    const row = text => page.withText(text).at(-1).parentNode;
    return {
        ...window, frame,
        profile: () => client.getProfileEditPage().getLocalProfile(),
        category: (name = "Lab") => client.getProfileEditPage().getLocalProfile()[name],
        /** Choose an entry of the menu of a property, or of the category */
        menu: (entry, name) => page.choose(page.menusWith(entry, name === undefined ? undefined : frame(name))[0], entry),
        /** Click on the small button of an array item: 0 changes it, 1 deletes it, 2 moves it up and 3 down */
        itemButton(text, index) {
            let item = row(text);
            while (page.all("img", item).length < 2) item = item.parentNode;
            const buttons = page.all("img", item)[0].parentNode.parentNode;
            page.act(() => { buttons.style.display = "inline-flex"; });
            page.click(buttons.childNodes[index]);
        },
        save() {
            page.click("Save and return");
            return take("save-profiles")[0]?.modifiedProfiles;
        },
    };
}

test("changes are kept in a copy until they are saved, and they can be discarded", t => {
    const { page, menu, category, save, client } = edit(t);
    menu("Delete property", "Name");
    assert.equal("Name" in category(), false);
    assert.equal("Name" in client.getProfiles().Ops.Lab, true);
    page.click("Discard changes");
    assert.ok(page.has("Choose a TDM profile"));
    page.choose(page.menusWith("Edit")[0], "Edit");
    assert.ok(page.has("Name"), "the page starts with the saved profile again");
    menu("Delete property", "Name");
    assert.deepEqual(Object.keys(save().Ops.Lab), [`DESCRIPTION_${id}`, "Mode", "Paths", "Aliases"]);
    assert.ok(page.has("Choose a TDM profile"));
});

test("a profile is deleted only after a question", t => {
    const { page, take } = edit(t);
    page.click("Delete this profile");
    page.click("Do Not Delete");
    assert.deepEqual(take(), []);
    page.click("Delete this profile");
    page.click("Delete");
    assert.deepEqual(Object.keys(take("save-profiles")[0].modifiedProfiles), ["For All Profiles", "Test"]);
    assert.ok(page.has("Choose a TDM profile") && !page.has("Ops"));
});

test("a scalar value is changed with the Enter key, a text that was only typed is forgotten", t => {
    const { page, frame, category } = edit(t);
    const box = () => page.all("input", frame("Name"))[0];
    page.type(box(), "two");
    page.leave();
    assert.deepEqual([box().value, category().Name.value], ["one", "one"]);
    page.enter(box(), "two");
    page.leave();
    assert.deepEqual([box().value, category().Name.value], ["two", "two"]);
});

test("the items of a list are added, changed, moved and deleted", t => {
    const { page, frame, category, itemButton } = edit(t);
    const paths = () => category().Paths.value.join(" ");
    page.click(page.find("Add item", frame("Paths")));
    const [box] = page.all("input", frame("Paths"));
    assert.equal(box.value, "", "a new item can be typed at once");
    page.type(box, "/d");
    page.click(page.find("OK", frame("Paths")));
    assert.equal(paths(), "/a /b /c /d");
    itemButton("/d", 2);
    itemButton("/a", 3);
    assert.equal(paths(), "/b /a /d /c");
    itemButton("/b", 2);
    itemButton("/c", 3);
    itemButton("/a", 1);
    assert.equal(paths(), "/b /d /c");
    itemButton("/d", 0);
    page.type(page.all("input", frame("Paths"))[0], "/x");
    page.click(page.find("Cancel", frame("Paths")));
    assert.ok(page.has("/d") && !page.has("/x"));
    assert.equal(paths(), "/b /d /c");
    // an item that was not confirmed is not added
    page.click(page.find("Add item", frame("Paths")));
    page.type(page.all("input", frame("Paths"))[0], "/e");
    page.click(page.find("Cancel", frame("Paths")));
    assert.equal(paths(), "/b /d /c");
});

test("a value that is not one of the choices is shown as it is, choices that are not texts do not close the editor", t => {
    const { page, frame, category } = edit(t, { Lab: {
        Put: property("Yes", { choices: ["NO", "YES"] }), Broken: property("A", { choices: ["A", { name: "B" }] }),
    } });
    const menu = () => page.menusWith("YES", frame("Put"))[0];
    assert.deepEqual([menu().value, menu().options.length], ["Yes", 3]);
    assert.equal(page.all("input", frame("Broken"))[0].value, "A");
    page.choose(menu(), "YES");
    assert.equal(category().Put.value, "YES");
    assert.equal(menu().options.length, 2);
});

test("a property never shows the value of another category", t => {
    const { page, frame, category } = edit(t, { "Beam-Current": { Limit: property("120") }, Beam: { "Current-Limit": property("300") } });
    page.click("Beam");
    const [box] = page.all("input", frame("Current-Limit"));
    assert.equal(box.value, "300");
    page.enter(box, "310");
    assert.deepEqual([category("Beam")["Current-Limit"].value, category("Beam-Current").Limit.value], ["310", "120"]);
});

test("the pairs of a map are changed together, and nothing is changed before OK", t => {
    const { page, frame, category, itemButton } = edit(t);
    itemButton("k2", 0);
    const [name, value] = page.all("input", frame("Aliases"));
    page.type(name, "key");
    page.type(value, "new value");
    assert.deepEqual(category().Aliases.value, [["k1", "v1"], ["k2", "v2"]]);
    page.click(page.find("OK", frame("Aliases")));
    page.click(page.find("Add item", frame("Aliases")));
    page.click(page.find("OK", frame("Aliases")));
    assert.deepEqual(category().Aliases.value, [["k1", "v1"], ["key", "new value"], ["", ""]]);
});

test("a moved pair of a map is shown at its new place, also if the pairs only differ in the place of a comma", t => {
    const pairs = [["LIST", "1,2"], ["LIST,1", "2"]];
    const { page, category, frame, itemButton } = edit(t, { Lab: { Aliases: property(pairs, { type: "[string,string][]" }) } });
    itemButton("LIST", 3);
    assert.deepEqual(category().Aliases.value, [pairs[1], pairs[0]]);
    assert.match(page.text(frame("Aliases")), /LIST,1\s*2\s*LIST\s*1,2/);
    itemButton("LIST", 1);
    assert.deepEqual(category().Aliases.value, [pairs[1]]);
});

test("a choice is selected in the list, and the choices can be edited", t => {
    const { page, frame, category } = edit(t);
    page.choose(page.menusWith("OFF", frame("Mode"))[0], "OFF");
    assert.equal(category().Mode.value, "OFF");
    page.click("Edit choices");
    page.type(page.all("input", frame("Mode"))[1], "AUTO");
    page.click(page.find("Add choice", frame("Mode")));
    page.click(page.find("OK", frame("Mode")));
    assert.deepEqual(category().Mode, property("AUTO", { choices: ["ON", "AUTO", "new-choice"] }));
    assert.equal(page.menusWith("AUTO", frame("Mode"))[0].value, "AUTO");
});

test("a property is renamed in its place, but not to the name of another one", t => {
    const { page, menu, category, frame } = edit(t);
    menu("Edit property title", "Name");
    const boxes = () => page.all("input").filter(({ value }) => ["Name", "Mode", "Lab name", "The name of the lab"].includes(value));
    page.type(boxes()[0], "Mode");
    page.click("OK");
    assert.ok(page.text().includes("Mode conflicts with an existing property name."));
    page.press("Escape");
    // TDM would not open the file again
    page.type(boxes()[0], `DESCRIPTION_${id.replace("0b", "0c")}`);
    page.click("OK");
    assert.ok(page.text().includes("conflicts with the name of a category description."));
    page.press("Escape");
    page.type(page.all("input").find(({ value }) => value.startsWith("DESCRIPTION_")), "Name");
    page.type(boxes()[0], "Lab name");
    page.type(boxes()[1], "What the lab is called");
    page.click("OK");
    assert.deepEqual(Object.keys(category()), [`DESCRIPTION_${id}`, "Lab name", "Mode", "Paths", "Aliases"]);
    assert.deepEqual(category()["Lab name"], property("one", { DESCRIPTION: "What the lab is called" }));
    assert.ok(page.all("input", frame("Lab name")).length > 0);

    menu("Move down", "Lab name");
    menu("Move up", "Aliases");
    assert.deepEqual(Object.keys(category()).slice(1), ["Mode", "Lab name", "Aliases", "Paths"]);
});

test("each kind of property can be added several times", t => {
    const { menu, category, save } = edit(t);
    for (const kind of ["primitive", "array", "choices", "map"]) {
        menu(`Add ${kind} type data`);
        menu(`Add ${kind} type data`);
    }
    const added = Object.entries(category()).slice(5);
    assert.deepEqual(added.map(([name]) => name), ["primitive", "array", "choices", "map"].flatMap(kind => [`new-${kind}`, `new-${kind}-1`]));
    assert.deepEqual(added.filter((_, index) => index % 2 === 0).map(([, { value }]) => value), [
        "new-value", ["new-value-0", "new-value-1"], "new-choice-1", [["key-1", "value-1"], ["key-2", "value-2"]],
    ]);
    assert.equal(Object.keys(save().Ops.Lab).length, 13);
});

test("categories are added, renamed with their description, and deleted", t => {
    const { page, menu, profile, category } = edit(t);
    menu("Add Empty Category");
    menu("Add Empty Category");
    assert.deepEqual(Object.keys(profile()), ["Lab", "Other", "New Category", "New Category-1"]);
    menu("Delete category");
    menu("Delete category");
    assert.deepEqual(Object.keys(profile()), ["Lab", "Other"]);

    page.click(page.withText("Lab")[0]);
    menu("Edit category title");
    const nameBox = () => page.all("input").find(({ value }) => ["Lab", "Other", "Laboratory"].includes(value));
    page.type(nameBox(), "Other");
    page.click("OK");
    assert.ok(page.text().includes("Other conflicts with an existing category name."));
    page.press("Escape");
    page.type(nameBox(), "Laboratory");
    page.type(page.all("textarea")[0], "New text");
    page.click("OK");
    assert.deepEqual(Object.keys(profile()), ["Laboratory", "Other"]);
    assert.equal(category("Laboratory")[`DESCRIPTION_${id}`], "New text");
    assert.ok(page.has("New text"));
    page.click("Other");
    assert.equal(page.has("New text"), false);
});

test("the filter finds properties by their name and description", t => {
    const { page } = edit(t);
    const names = () => ["Name", "Mode", "Paths", "Aliases"].filter(name => page.has(name)).join(" ");
    const filter = page.all("input").find(input => input.getAttribute("placeholder") === "Filter properties");
    page.type(filter, " OF THE ");
    assert.equal(names(), "Name");
    page.type(filter, "a");
    assert.equal(names(), "Name Paths Aliases");
    page.type(filter, "");
    assert.equal(names(), "Name Mode Paths Aliases");
});

test("a property moves past the ones that the filter shows", t => {
    const { page, menu, category } = edit(t);
    const names = () => Object.keys(category()).slice(1).join(" ");
    const filter = page.all("input").find(input => input.getAttribute("placeholder") === "Filter properties");
    page.type(filter, "a"); // without Mode
    menu("Move down", "Name");
    assert.equal(names(), "Mode Paths Name Aliases");
    page.type(filter, "name");
    menu("Move down", "Name");
    assert.equal(names(), "Mode Paths Name Aliases", "no other one is shown");
    page.type(filter, "");
    menu("Move up", "Name");
    assert.equal(names(), "Mode Name Paths Aliases");
});

test("the archive category of the SNS is offered at that site only, and once", t => {
    const { page } = edit(t);
    assert.equal(page.menusWith("Add Archive Category for SNS").length, 0);
    t.mock.timers.reset();
    const sns = edit(t, { Lab: lab() }, { site: "sns-office-engineer" });
    sns.menu("Add Archive Category for SNS");
    sns.menu("Add Archive Category for SNS");
    assert.equal(Object.keys(sns.profile()).length, 2);
});
