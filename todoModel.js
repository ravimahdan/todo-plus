/**
 * Task list logic. No Cinnamon imports, so it can be tested with node:
 *     node --test tests/
 */

const MAX_UNDO = 20;

/**
 * Parse "YYYY-MM-DD" or "YYYY-MM-DD HH:MM" as local time.
 * Returns {date, hasTime}, or null when the text is not a real date.
 */
function parseDue(text) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(String(text || "").trim());
    if (!m) return null;

    const [year, month, day, hour, minute] = [m[1], m[2], m[3], m[4] || 0, m[5] || 0].map(Number);
    const date = new Date(year, month - 1, day, hour, minute);
    // Date() rolls over impossible values such as 30 February, so compare the parts
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
        || hour > 23 || minute > 59) {
        return null;
    }
    return { date, hasTime: m[4] !== undefined };
}

/** A task with only a date is overdue once that day has ended. */
function isOverdue(task, now) {
    const due = parseDue(task.due);
    if (!due || task.done) return false;
    if (due.hasTime) return due.date <= now;
    const d = due.date;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) <= now;
}

function reminderKey(task) {
    return `${task.due}|${task.name}`;
}

class Task {
    constructor(name, done = false, important = false, due = "") {
        this.name = name;
        this.done = done;
        this.important = important;
        this.due = due;
        this.selected = false;
    }

    static fromSettings(row) {
        return new Task(
            // The settings window cannot enter a line break, so "\n" is accepted there
            String(row["name"] ?? "").replace(/\\n/g, "\n"),
            Boolean(row["is-marked-done"]),
            Boolean(row["is-marked-important"]),
            String(row["due"] ?? "").trim()
        );
    }

    toSettings() {
        return {
            "is-marked-done": this.done,
            "is-marked-important": this.important,
            "name": this.name,
            "due": this.due
        };
    }

    equals(other) {
        return this.name === other.name && this.done === other.done
            && this.important === other.important && this.due === other.due;
    }
}

class TodoModel {
    constructor() {
        this.tasks = [];    // always in the user's manual order
        this._undo = [];
    }

    /** Replace all tasks. Unchanged tasks keep their object, and so their selection. */
    load(rows) {
        const old = this.tasks.slice();
        const validRows = Array.isArray(rows)
            ? rows.filter(row => row && typeof row === "object" && !Array.isArray(row))
            : [];
        this.tasks = validRows.map(row => {
            const task = Task.fromSettings(row);
            const i = old.findIndex(o => o.equals(task));
            return i >= 0 ? old.splice(i, 1)[0] : task;
        });
    }

    toSettings() {
        return this.tasks.map(task => task.toSettings());
    }

    has(task) {
        return this.tasks.includes(task);
    }

    add(name = "", due = "") {
        const task = new Task(name, false, false, due);
        this.tasks.push(task);
        return task;
    }

    get selected() {
        return this.tasks.filter(task => task.selected);
    }

    get doneCount() {
        return this.tasks.filter(task => task.done).length;
    }

    deselectAll() {
        this.tasks.forEach(task => { task.selected = false; });
    }

    /** Set the flag on every task, or clear it when they all have it already. */
    toggle(tasks, flag) {
        const value = !tasks.every(task => task[flag]);
        tasks.forEach(task => { task[flag] = value; });
    }

    /** Remove tasks. They can be restored with undoRemove() unless undoable is false. */
    remove(tasks, undoable = true) {
        const removed = this.tasks
            .map((task, index) => ({ task, index }))
            .filter(entry => tasks.includes(entry.task));
        if (removed.length === 0) return 0;

        this.tasks = this.tasks.filter(task => !tasks.includes(task));
        if (undoable) {
            this._undo.push(removed);
            if (this._undo.length > MAX_UNDO) this._undo.shift();
        }
        return removed.length;
    }

    clearDone() {
        return this.remove(this.tasks.filter(task => task.done));
    }

    /** How many tasks the next undo restores. */
    get undoCount() {
        return this._undo.length ? this._undo[this._undo.length - 1].length : 0;
    }

    undoRemove() {
        const removed = this._undo.pop() || [];
        removed.forEach(({ task, index }) => {
            task.selected = false;
            this.tasks.splice(Math.min(index, this.tasks.length), 0, task);
        });
        return removed.length;
    }

    /** Sorting only affects this view. It never changes the stored order. */
    view({ sort = false, doneFirst = false, importantFirst = false, hideDone = false } = {}) {
        const rank = task => this._rank(task, { sort, doneFirst, importantFirst });
        return this.tasks
            .filter(task => !(hideDone && task.done))
            .map((task, i) => ({ task, i, rank: rank(task) }))
            .sort((a, b) => a.rank - b.rank || a.i - b.i)
            .map(entry => entry.task);
    }

    _rank(task, { sort, doneFirst, importantFirst }) {
        return (sort && task.done !== Boolean(doneFirst) ? 2 : 0)
            + (importantFirst && !task.important ? 1 : 0);
    }

    /**
     * Move tasks one place up (-1) or down (1) as displayed.
     * A task never leaves its sorted group, because sorting would put it straight back.
     */
    move(tasks, direction, options = {}) {
        const shown = this.view(options);
        const order = direction < 0 ? shown.slice() : shown.slice().reverse();
        let moved = false;

        order.filter(task => tasks.includes(task)).forEach(task => {
            const at = shown.indexOf(task);
            const other = shown[at + direction];
            if (!other || tasks.includes(other)) return;
            if (this._rank(other, options) !== this._rank(task, options)) return;

            const a = this.tasks.indexOf(task);
            const b = this.tasks.indexOf(other);
            [this.tasks[a], this.tasks[b]] = [other, task];
            [shown[at], shown[at + direction]] = [other, task];
            moved = true;
        });
        return moved;
    }

    /** Open tasks whose reminder time has come and whose key is not in `reminded`. */
    dueReminders(now, reminded, leadMinutes = 0, dayHour = 9) {
        return this.tasks.filter(task => {
            const due = parseDue(task.due);
            if (!due || task.done || reminded.includes(reminderKey(task))) return false;
            const at = new Date(due.date);
            if (due.hasTime) {
                // Subtract elapsed time even across a daylight saving transition.
                at.setTime(at.getTime() - leadMinutes * 60000);
            } else {
                at.setHours(dayHour);
            }
            return at <= now;
        });
    }
}

module.exports = { Task, TodoModel, parseDue, isOverdue, reminderKey };
