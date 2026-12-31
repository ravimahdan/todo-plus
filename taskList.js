const Cinnamon = imports.gi.Cinnamon;
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const St = imports.gi.St;
const Tooltips = imports.ui.tooltips;

const { _ } = require("./i18n");
const { parseDue, isOverdue } = require("./todoModel");

const DONE_OPACITY = 160;

function makeIcon(name, size, styleClass) {
    const icon = new St.Icon({ icon_type: St.IconType.SYMBOLIC, icon_size: size, style_class: styleClass });
    // The icon chooser returns either an icon name or the path of an image file
    if (name.startsWith("/")) {
        icon.set_gicon(new Gio.FileIcon({ file: Gio.File.new_for_path(name) }));
    } else {
        icon.set_icon_name(name);
    }
    return icon;
}

function formatDue(text, now = new Date()) {
    const due = parseDue(text);
    if (!due) return _("Invalid date: %s").format(text);

    const d = due.date;
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((day - today) / 86400000);

    let label;
    if (days === 0) label = _("Today");
    else if (days === 1) label = _("Tomorrow");
    else if (days === -1) label = _("Yesterday");
    else {
        const date = GLib.DateTime.new_local(d.getFullYear(), d.getMonth() + 1, d.getDate(), 0, 0, 0);
        label = date.format(d.getFullYear() === now.getFullYear() ? "%a %-d %b" : "%-d %b %Y");
    }
    if (due.hasTime) {
        label += " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    }
    return label;
}

/** Draws the tasks and handles the mouse and keyboard on them. */
class TaskList {
    constructor(desklet) {
        this.desklet = desklet;
        this._entry = null;

        const th = desklet.theme.tasks;
        this.box = new St.BoxLayout({ vertical: true });
        this.actor = new St.ScrollView({ style_class: "todoplus-scroll" });
        this.actor.set_policy(St.PolicyType.NEVER, St.PolicyType.NEVER);
        this.actor.add_actor(this.box);
        if (th.maxHeight > 0) this.actor.style = `max-height: ${th.maxHeight}px;`;

        const tasks = desklet.visibleTasks();
        for (let i = 0; i < tasks.length; i += th.columns) {
            const row = new St.BoxLayout({ style: `spacing: ${th.columnSpacing}px;` });
            tasks.slice(i, i + th.columns).forEach(task => row.add_actor(this._makeTask(task)));
            this.box.add_actor(row);
        }
        if (tasks.length === 0) this.box.add_actor(this._makePlaceholder());
    }

    _makePlaceholder() {
        const empty = this.desklet.model.tasks.length === 0;
        const button = new St.Button({ style_class: "todoplus-placeholder", x_fill: true });
        button.set_child(this.makeTextRow(empty ? _("No tasks. Click here to add one.") : _("All tasks are done.")));
        button.set_width(this.desklet.theme.tasks.width);
        button.connect("clicked", () => this.desklet.addTask());
        return button;
    }

    /** A line of text in the task font that starts exactly where the task names start. */
    makeTextRow(text) {
        const th = this.desklet.theme.tasks;
        const row = new St.BoxLayout({ style_class: "todoplus-text-row" });
        if (!this.desklet.followSystemTheme) {
            row.style = this._fontStyle() + `border: ${th.borderWidth}px solid transparent;`;
        }
        if (th.iconSize >= 1) {
            const space = new St.Bin({ style_class: "todoplus-check", opacity: 0 });
            space.set_child(makeIcon(th.iconOpen, th.iconSize, "todoplus-check-icon"));
            row.add(space, { y_fill: false, y_align: St.Align.MIDDLE });
        }
        row.add(new St.Label({ text, style_class: "todoplus-name" }),
            { expand: true, y_fill: false, y_align: St.Align.MIDDLE });
        return row;
    }

    _fontStyle() {
        const th = this.desklet.theme.tasks;
        return `font-family: '${th.fontFamily}'; font-size: ${th.fontSize}px; color: ${th.color};`
            + `font-weight: ${th.fontWeight}; font-style: ${th.fontStyle};`
            + `text-shadow: ${th.shadow ? "1px 1px 6px " + th.shadowColor : "none"};`;
    }

    _makeTask(task) {
        const th = this.desklet.theme.tasks;
        const background = task.important ? th.backgroundImportant : th.background;
        const border = task.important ? th.borderColorImportant : th.borderColor;

        const actor = new St.BoxLayout({
            style_class: task.selected ? "todoplus-task selected" : "todoplus-task",
            reactive: true,
            track_hover: true
        });
        if (this.desklet.followSystemTheme) {
            if (task.important) actor.add_style_class_name("important");
            if (task.selected) {
                actor.add_style_class_name("popup-menu-item");
                actor.add_style_pseudo_class("active");
            }
        } else {
            actor.style = this._fontStyle()
                + (th.transparent ? "" : `background-color: ${background};`)
                + `border: ${th.borderWidth}px solid ${border};`;
        }
        actor.set_width(th.width);
        actor.set_opacity(task.done ? DONE_OPACITY : 255);

        if (th.iconSize >= 1) {
            const check = new St.Bin({ style_class: "todoplus-check", reactive: true, track_hover: true });
            check.set_child(makeIcon(task.done ? th.iconDone : th.iconOpen, th.iconSize, "todoplus-check-icon"));
            this._onPress(check, task, () => this.desklet.toggleFlag([task], "done"));
            actor.add(check, { y_fill: false, y_align: St.Align.MIDDLE });
        }

        const texts = new St.BoxLayout({ vertical: true, reactive: true });
        if (this.desklet.editing && this.desklet.editing.task === task) {
            texts.add_actor(this._makeEntry(task));
        } else {
            const label = new St.Label({ text: task.name, style_class: "todoplus-name" });
            label.style = `text-decoration: ${task.done ? "line-through" : "none"};`;
            label.clutter_text.set_line_wrap(true);
            label.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
            label.clutter_text.set_ellipsize(Pango.EllipsizeMode.NONE);
            texts.add_actor(label);
            this._onPress(texts, task, () => this.desklet.startEditing(task));
        }
        if (task.due) {
            const late = !parseDue(task.due) || isOverdue(task, new Date());
            texts.add_actor(new St.Label({
                text: formatDue(task.due),
                style_class: late ? "todoplus-due overdue" : "todoplus-due"
            }));
        }
        actor.add(texts, { expand: true, x_fill: true, y_fill: false, y_align: St.Align.MIDDLE });

        this._onPress(actor, task, () => this.desklet.toggleSelected(task));
        if (this.desklet.taskTooltips) new Tooltips.Tooltip(actor, task.name);
        return actor;
    }

    /** Left button runs the action, right selects and middle removes. */
    _onPress(actor, task, onLeft) {
        const handles = button => button === Clutter.BUTTON_PRIMARY || button === Clutter.BUTTON_MIDDLE
            // Without a toolbar a selection has no use, so let the desklet menu open
            || (button === Clutter.BUTTON_SECONDARY && this.desklet.toolbarEnabled);

        actor.connect("button-press-event", (_actor, event) => {
            const button = event.get_button();
            if (!handles(button)) return Clutter.EVENT_PROPAGATE;
            if (button === Clutter.BUTTON_PRIMARY) onLeft();
            else if (button === Clutter.BUTTON_SECONDARY) this.desklet.toggleSelected(task);
            else this.desklet.removeTasks([task], this.desklet.confirmTaskDelete);
            return Clutter.EVENT_STOP;
        });
        // The desklet opens its menu on release
        actor.connect("button-release-event", (_actor, event) =>
            handles(event.get_button()) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE);
    }

    _makeEntry(task) {
        const entry = new St.Entry({ text: task.name, style_class: "todoplus-entry" });
        if (this.desklet.followSystemTheme) entry.add_style_class_name("entry");
        const text = entry.clutter_text;
        text.set_single_line_mode(false);
        text.set_activatable(false);
        text.set_line_wrap(true);
        text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);

        text.connect("text-changed", () => this.desklet.updateDraft(entry.get_text()));
        text.connect("key-press-event", (_actor, event) => {
            const key = event.get_key_symbol();
            if (key === Clutter.KEY_Escape) {
                this.desklet.finishEditing(false);
                return Clutter.EVENT_STOP;
            }
            if (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) {
                if (event.get_state() & Clutter.ModifierType.SHIFT_MASK) {
                    text.delete_selection();
                    text.insert_text("\n", text.get_cursor_position());
                } else {
                    this.desklet.finishEditing(true);
                }
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        text.connect("key-focus-out", () => {
            // Also emitted while a redraw destroys this entry
            if (this._entry === entry) this.desklet.finishEditing(true);
        });
        // Clicks in the entry place the cursor and must not reach the task
        entry.connect("button-press-event", () => Clutter.EVENT_STOP);
        entry.connect("button-release-event", () => Clutter.EVENT_STOP);

        this._entry = entry;
        return entry;
    }

    /** Reserve room for a scrollbar only when it is needed. Call once the list is on the stage. */
    updateScrollbar() {
        const { maxHeight } = this.desklet.theme.tasks;
        const [, height] = this.box.get_preferred_height(-1);
        if (maxHeight > 0 && height > maxHeight * global.ui_scale) {
            this.actor.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        }
    }

    /** Give the keyboard to the open entry. Call once the list is on the stage. */
    focusEntry() {
        if (!this._entry || global.stage_input_mode === Cinnamon.StageInputMode.FULLSCREEN) return;
        global.set_stage_input_mode(Cinnamon.StageInputMode.FOCUSED);
        this._entry.grab_key_focus();
        global.set_stage_input_mode(Cinnamon.StageInputMode.NORMAL);
        this._entry.clutter_text.set_cursor_position(-1);
    }

    get scrollPosition() {
        return this.actor.get_vscroll_bar().get_adjustment().get_value();
    }

    set scrollPosition(value) {
        this.actor.get_vscroll_bar().get_adjustment().set_value(value);
    }

    scrollToEntry() {
        if (!this._entry) return;
        const adjustment = this.actor.get_vscroll_bar().get_adjustment();
        const [, y] = this._entry.get_transformed_position();
        const [, top] = this.box.get_transformed_position();
        const start = y - top;
        const end = start + this._entry.get_height();
        if (start < adjustment.value) adjustment.set_value(start);
        else if (end > adjustment.value + adjustment.page_size) adjustment.set_value(end - adjustment.page_size);
    }

    /** Call before destroying the actor, so losing focus is not taken as a commit. */
    detach() {
        this._entry = null;
    }
}

module.exports = { TaskList };
