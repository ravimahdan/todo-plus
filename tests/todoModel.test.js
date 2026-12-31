const test = require("node:test");
const assert = require("node:assert");
const { TodoModel, parseDue, isOverdue, reminderKey } = require("../todoModel.js");

function make(spec) {   // "a b! c*"  ! = important, * = done
    const m = new TodoModel();
    m.load(spec.split(" ").filter(Boolean).map(s => ({
        "name": s[0], "is-marked-done": s.includes("*"), "is-marked-important": s.includes("!")
    })));
    return m;
}
const names = tasks => tasks.map(t => t.name).join("");
const pick = (m, s) => m.tasks.filter(t => s.includes(t.name));

test("sorting is stable however often it is rendered", () => {
    const m = make("a* b c* d");
    for (let i = 0; i < 3; i++) {
        assert.equal(names(m.view({ sort: true })), "bdac");
        assert.equal(names(m.view({ sort: true, doneFirst: true })), "acbd");
    }
    assert.equal(names(m.tasks), "abcd");
});

test("important first applies inside the done groups", () => {
    const m = make("a b! c* d!*");
    assert.equal(names(m.view({ sort: true, importantFirst: true })), "badc");
    assert.equal(names(m.view({ importantFirst: true })), "bdac");
    assert.equal(names(m.view({ hideDone: true })), "ab");
});

test("undo puts tasks back in place, last deletion first", () => {
    const m = make("a b c d");
    m.remove(pick(m, "bd"));
    m.remove(pick(m, "a"));
    assert.equal(names(m.tasks), "c");
    assert.equal(m.undoRemove(), 1);
    assert.equal(names(m.tasks), "ac");
    assert.equal(m.undoCount, 2);
    m.undoRemove();
    assert.equal(names(m.tasks), "abcd");
    assert.equal(m.undoRemove(), 0);
});

test("clearing done tasks can be undone", () => {
    const m = make("a* b c*");
    assert.equal(m.clearDone(), 2);
    assert.equal(names(m.tasks), "b");
    m.undoRemove();
    assert.equal(names(m.tasks), "abc");
});

test("moving respects blocks, edges and groups", () => {
    const m = make("a b c d");
    m.move(pick(m, "bc"), -1);
    assert.equal(names(m.tasks), "bcad");
    assert.equal(m.move(pick(m, "bc"), -1), false);
    m.move(pick(m, "bc"), 1);
    assert.equal(names(m.tasks), "abcd");

    const g = make("a b* c");
    assert.equal(g.move(pick(g, "c"), 1, { sort: true }), false);
    g.move(pick(g, "c"), -1, { sort: true });
    assert.equal(names(g.view({ sort: true })), "cab");
});

test("toggle sets mixed tasks, then clears them", () => {
    const m = make("a* b");
    m.toggle(m.tasks, "done");
    assert.equal(m.doneCount, 2);
    m.toggle(m.tasks, "done");
    assert.equal(m.doneCount, 0);
});

test("loading tolerates bad rows and keeps unchanged tasks", () => {
    const m = make("a b");
    const a = m.tasks[0];
    a.selected = true;
    m.load([{ "name": "x" }, null, {}, ...m.toSettings()]);
    assert.equal(m.tasks.length, 4);
    assert.equal(m.tasks[2], a);
    assert.equal(m.selected.length, 1);
    m.load(undefined);
    assert.equal(m.tasks.length, 0);
});

test("due dates", () => {
    for (const bad of ["", "soon", "2026-02-30", "2026-13-01", "2026-01-01 24:00", "2026-01-01 10:60"]) {
        assert.equal(parseDue(bad), null, bad);
    }
    assert.equal(parseDue("2028-02-29").hasTime, false);
    assert.equal(parseDue("2026-01-05 09:30").date.getMinutes(), 30);

    const day = { due: "2026-01-05", done: false };
    assert.equal(isOverdue(day, new Date(2026, 0, 5, 23, 59)), false);
    assert.equal(isOverdue(day, new Date(2026, 0, 6, 0, 0)), true);
    assert.equal(isOverdue({ ...day, done: true }, new Date(2027, 0, 1)), false);
});

test("reminders fire once, at the right time", () => {
    const m = new TodoModel();
    const t = m.add("call", "2026-01-05 10:00");
    m.add("day", "2026-01-06");
    assert.equal(names(m.dueReminders(new Date(2026, 0, 5, 9, 44), [], 15)), "");
    assert.equal(names(m.dueReminders(new Date(2026, 0, 5, 9, 45), [], 15)), "call");
    assert.equal(names(m.dueReminders(new Date(2026, 0, 5, 12), [reminderKey(t)])), "");
    assert.equal(names(m.dueReminders(new Date(2026, 0, 6, 9), [reminderKey(t)])), "day");
});

test("invalid settings containers and non-object rows do not create tasks", () => {
    const model = new TodoModel();
    model.load("broken");
    assert.deepEqual(model.tasks, []);
    model.load([true, [], "text", { name: "keep" }]);
    assert.equal(names(model.tasks), "keep");
});

test("reminder lead uses elapsed minutes across the spring clock change", () => {
    const previous = process.env.TZ;
    try {
        process.env.TZ = "America/New_York";
        const model = new TodoModel();
        const task = model.add("call", "2026-03-08 03:15");
        assert.deepEqual(model.dueReminders(new Date("2026-03-08T01:44:00-05:00"), [], 30), []);
        assert.deepEqual(model.dueReminders(new Date("2026-03-08T01:45:00-05:00"), [], 30), [task]);
    } finally {
        if (previous === undefined) delete process.env.TZ;
        else process.env.TZ = previous;
    }
});
