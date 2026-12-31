const Desklet = imports.ui.desklet;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const ModalDialog = imports.ui.modalDialog;
const Pango = imports.gi.Pango;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const St = imports.gi.St;

const { _ } = require("./i18n");
const { TodoModel, reminderKey } = require("./todoModel");
const { TaskList } = require("./taskList");
const { Toolbar } = require("./toolbar");

const TASKS_KEY = "todo-list";
const REMINDED_KEY = "reminded-tasks";
const BASE_WIDTH = 150;
const SAVE_DELAY_MS = 1000;
const TICK_SECONDS = 20;

// setting key -> property on the desklet
const BINDINGS = {
    "follow-system-theme": "followSystemTheme",
    "scale-size": "scaleSize",
    "column-number": "columns",
    "max-height": "maxHeight",
    "is-task-bg-transparent": "taskTransparent",
    "task-background": "taskBackground",
    "task-background-important": "taskBackgroundImportant",
    "task-border-width": "taskBorderWidth",
    "task-border-color": "taskBorderColor",
    "task-border-color-important": "taskBorderColorImportant",
    "task-icon-size": "taskIconSize",
    "task-not-marked-icon": "iconOpen",
    "task-marked-icon": "iconDone",
    "font": "font",
    "text-color": "textColor",
    "text-shadow": "textShadow",
    "text-shadow-color": "textShadowColor",
    "is-toolbar-enabled": "toolbarEnabled",
    "are-toolbar-tooltips-enabled": "toolbarTooltips",
    "are-task-tooltips-enabled": "taskTooltips",
    "are-delete-task-dialogs-enabled": "confirmTaskDelete",
    "are-delete-toolbar-dialogs-enabled": "confirmToolbarDelete",
    "show-counter": "showCounter",
    "is-sort-enabled": "sortEnabled",
    "is-sort-reversed": "doneFirst",
    "is-important-first": "importantFirst",
    "hide-completed": "hideDone",
    "reminders-enabled": "remindersEnabled",
    "reminder-lead": "reminderLead",
    "reminder-hour": "reminderHour",
    "toolbar-background": "toolbarBackground",
    "toolbar-icon-size": "toolbarIconSize",
    "toolbar-font-color": "toolbarColor",
    "toolbar-border-width": "toolbarBorderWidth",
    "toolbar-border-color": "toolbarBorderColor",
    "show-decorations": "showDecorations",
    "desklet-header": "headerText"
};

class TodoPlusDesklet extends Desklet.Desklet {
    _init(metadata, deskletId) {
        // Every instance gets the same metadata object, but decorations are set per instance
        super._init(Object.assign({}, metadata), deskletId);

        this.model = new TodoModel();
        this.editing = null;        // {task, original, isNew}
        this._renderId = 0;
        this._saveId = 0;
        this._dialogProcess = null;
        this._removed = false;

        this.settings = new Settings.DeskletSettings(this, metadata.uuid, deskletId);
        // The destroy signal is synchronous. Waiting for the fade-out to finish
        // can unregister the replacement instance's settings after a reload.
        this.connect("destroy", () => this._dispose());
        for (const key in BINDINGS) {
            this.settings.bind(key, BINDINGS[key], () => this._onSettingChanged());
        }
        // Emitted only for changes made elsewhere, such as in the settings window
        this.settings.connect("changed::" + TASKS_KEY, () => this._onTasksChangedOutside());

        this._interfaceSettings = new Gio.Settings({ schema_id: "org.cinnamon.desktop.interface" });
        this._decorationsId = global.settings.connect("changed::desklet-decorations", () => this.queueRender());
        this._textScaleId = this._interfaceSettings.connect("changed::text-scaling-factor",
            () => this.queueRender());

        // Clicking a window ends editing. The entry does not always notice this itself.
        this._focusWindowId = global.display.connect("notify::focus-window", () => {
            if (global.display.focus_window) this.finishEditing(true);
        });

        this.model.load(this.settings.getValue(TASKS_KEY));
        this._buildMenu();
        this._applyDecorations();

        this._tickId = Mainloop.timeout_add_seconds(TICK_SECONDS, () => this._tick());
        this._day = new Date().toDateString();
    }

    on_desklet_added_to_desktop() {
        // Drawing measures the list, which works only once it is on the stage
        this._render();
        this._checkReminders();
    }

    _dispose() {
        this._removed = true;
        if (this._saveId) this._save();
        if (this._renderId) Mainloop.source_remove(this._renderId);
        Mainloop.source_remove(this._tickId);
        this._renderId = 0;
        if (this._dialogProcess) this._dialogProcess.force_exit();
        global.display.disconnect(this._focusWindowId);
        global.settings.disconnect(this._decorationsId);
        this._interfaceSettings.disconnect(this._textScaleId);
        if (this.taskList) this.taskList.detach();
        this.settings.finalize();
    }

    // ---- Saving and settings ----

    _save() {
        if (this._saveId) {
            Mainloop.source_remove(this._saveId);
            this._saveId = 0;
        }
        this.settings.setValue(TASKS_KEY, this.model.toSettings());
    }

    /** Save and redraw after any change to the tasks. */
    _changed() {
        this._save();
        this.queueRender();
    }

    _onSettingChanged() {
        this._applyDecorations();
        this.queueRender();
    }

    _onTasksChangedOutside() {
        // The settings window wins over a draft, otherwise one would undo the other
        if (this._saveId) {
            Mainloop.source_remove(this._saveId);
            this._saveId = 0;
        }
        this.editing = null;
        this.model.load(this.settings.getValue(TASKS_KEY));
        this.queueRender();
        this._checkReminders();
    }

    _applyDecorations() {
        this.setHeader(this.headerText);
        this.metadata["prevent-decorations"] = !this.showDecorations;
        this._updateDecoration();
    }

    // ---- Actions ----

    get _viewOptions() {
        return {
            sort: this.sortEnabled,
            doneFirst: this.doneFirst,
            importantFirst: this.importantFirst,
            hideDone: this.hideDone
        };
    }

    visibleTasks() {
        return this.model.view(this._viewOptions);
    }

    addTask() {
        this.finishEditing(true);
        const task = this.model.add();
        this.editing = { task, original: "", isNew: true };
        this.queueRender();
    }

    startEditing(task) {
        this.finishEditing(true);
        this.editing = { task, original: task.name, isNew: false };
        this.queueRender();
    }

    /** Keep the typed text, and write it to disk shortly after typing stops. */
    updateDraft(text) {
        if (!this.editing) return;
        this.editing.task.name = text;
        if (this._saveId) Mainloop.source_remove(this._saveId);
        this._saveId = Mainloop.timeout_add(SAVE_DELAY_MS, () => {
            this._saveId = 0;
            this._save();
            return GLib.SOURCE_REMOVE;
        });
    }

    finishEditing(keep) {
        if (!this.editing) return;
        const { task, original, isNew } = this.editing;
        this.editing = null;

        const name = keep ? task.name.trim() : "";
        if (name) {
            this._rename(task, name, original);
        } else if (isNew) {
            this.model.remove([task], false);
        } else {
            task.name = original;
        }
        this._changed();
    }

    /** Set a name without repeating a reminder that was already shown. */
    _rename(task, name, oldName, due = task.due) {
        const oldKey = reminderKey({ name: oldName, due: task.due });
        const dueChanged = due !== task.due;
        task.name = name;
        task.due = due;

        const reminded = this._reminded;
        if (!dueChanged && name !== oldName && reminded.includes(oldKey)) {
            this.settings.setValue(REMINDED_KEY, reminded.concat(reminderKey(task)));
        }
    }

    toggleSelected(task) {
        this.finishEditing(true);
        task.selected = this.toolbarEnabled && !task.selected;
        this.queueRender();
    }

    toggleFlag(tasks, flag) {
        this.finishEditing(true);
        this.model.toggle(tasks, flag);
        this.model.deselectAll();
        this._changed();
    }

    moveTasks(tasks, direction) {
        this.finishEditing(true);
        if (this.model.move(tasks, direction, this._viewOptions)) this._changed();
    }

    removeTasks(tasks, confirm) {
        this.finishEditing(true);
        const remove = () => {
            this.model.remove(tasks);
            this._changed();
        };
        if (!confirm) {
            remove();
            return;
        }
        const question = tasks.length === 1
            ? _("Are you sure you want to remove this task?")
            : _("Are you sure you want to remove %d tasks?").format(tasks.length);
        new ModalDialog.ConfirmDialog(question, remove).open();
    }

    undoRemove() {
        this.finishEditing(true);
        if (this.model.undoRemove()) this._changed();
    }

    clearDone() {
        this.finishEditing(true);
        if (this.model.clearDone()) this._changed();
    }

    setHideDone(hide) {
        this.finishEditing(true);
        this.hideDone = hide;   // bound, so this also saves the setting
        this.model.deselectAll();
        this.queueRender();
    }

    // ---- Edit window ----

    /** Edit tasks one after another in a GTK window. */
    editInDialog(tasks) {
        this.finishEditing(true);
        this.model.deselectAll();
        this.queueRender();
        if (this._dialogProcess) return;

        const [task, ...rest] = tasks;
        if (!task) return;

        const input = JSON.stringify({
            name: task.name,
            due: task.due,
            labels: {
                title: _("Edit task"), ok: _("Save"), cancel: _("Cancel"),
                due: _("Due date"), time: _("At a set time")
            }
        });
        try {
            this._dialogProcess = Gio.Subprocess.new(
                ["python3", this.metadata.path + "/edit_dialog.py"],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE
            );
        } catch (e) {
            global.logError(e);
            Main.notifyError(_("Could not open the edit window"), e.message);
            return;
        }

        this._dialogProcess.communicate_utf8_async(input, null, (process, result) => {
            this._dialogProcess = null;
            if (this._removed) return;
            try {
                const [, output] = process.communicate_utf8_finish(result);
                if (!process.get_successful()) throw new Error("edit_dialog.py failed");
                if (output) this._applyDialogResult(task, JSON.parse(output));
            } catch (e) {
                global.logError(e);
                Main.notifyError(_("The task was not changed"), e.message);
                return;
            }
            this.editInDialog(rest);
        });
    }

    _applyDialogResult(task, { name, due }) {
        this.finishEditing(true);
        if (this.model.has(task)) {
            this._rename(task, name, task.name, due);
        } else {
            // Changed or removed elsewhere in the meantime, so keep the text as a new task
            this.model.add(name, due);
        }
        this._changed();
        this._checkReminders();
    }

    // ---- Reminders ----

    get _reminded() {
        const value = this.settings.getValue(REMINDED_KEY);
        return Array.isArray(value) ? value : [];
    }

    _tick() {
        this._checkReminders();
        // "Today" and overdue colours depend on the time. Never redraw under the user's cursor.
        const day = new Date().toDateString();
        const timed = this.model.tasks.some(task => task.due && !task.done);
        if (!this.editing && (timed || day !== this._day)) {
            this._day = day;
            this.queueRender();
        }
        return GLib.SOURCE_CONTINUE;
    }

    _checkReminders() {
        if (!this.remindersEnabled || this.editing) return;
        const reminded = this._reminded;
        const tasks = this.model.dueReminders(new Date(), reminded, this.reminderLead, this.reminderHour);
        if (tasks.length === 0) return;

        tasks.forEach(task => Main.notify(_("Task due: %s").format(task.due), task.name));
        // Forget reminders of tasks that no longer exist
        const current = this.model.tasks.map(reminderKey);
        this.settings.setValue(REMINDED_KEY,
            reminded.filter(key => current.includes(key)).concat(tasks.map(reminderKey)));
    }

    // ---- Drawing ----

    _loadTheme() {
        const textScale = this._interfaceSettings.get_double("text-scaling-factor");
        const font = Pango.font_description_from_string(this.font);
        const styles = { [Pango.Style.OBLIQUE]: "oblique", [Pango.Style.ITALIC]: "italic" };

        // Sizes set in CSS are scaled by Cinnamon. Widths set on actors are not.
        this.theme = {
            spacing: Math.round(4 * this.scaleSize),
            toolbar: {
                background: this.toolbarBackground,
                color: this.toolbarColor,
                iconSize: this.toolbarIconSize * textScale,
                borderColor: this.toolbarBorderColor,
                borderWidth: this.toolbarBorderWidth
            },
            tasks: {
                columns: this.columns,
                columnSpacing: Math.round(5 * this.scaleSize),
                width: Math.round(BASE_WIDTH * this.scaleSize * global.ui_scale * textScale),
                maxHeight: this.maxHeight,
                fontFamily: (font.get_family() || "sans-serif").replace(/['"\\]/g, ""),
                fontSize: Math.floor(font.get_size() / Pango.SCALE) * textScale || 13,
                fontWeight: Number(font.get_weight()),
                fontStyle: styles[font.get_style()] || "normal",
                color: this.textColor,
                shadow: this.textShadow,
                shadowColor: this.textShadowColor,
                transparent: this.taskTransparent,
                background: this.taskBackground,
                backgroundImportant: this.taskBackgroundImportant,
                borderColor: this.taskBorderColor,
                borderColorImportant: this.taskBorderColorImportant,
                borderWidth: this.taskBorderWidth,
                iconSize: this.taskIconSize * textScale,
                iconOpen: this.iconOpen,
                iconDone: this.iconDone
            }
        };
    }

    /**
     * Redraw when idle. This merges bursts of changes, and avoids destroying
     * an actor while its own event handler is still running.
     */
    queueRender() {
        if (this._renderId || this._removed) return;
        this._renderId = Mainloop.idle_add(() => {
            this._renderId = 0;
            this._render();
            return GLib.SOURCE_REMOVE;
        });
    }

    _render() {
        if (!this.actor.get_stage()) return;
        this._loadTheme();
        const scroll = this.taskList ? this.taskList.scrollPosition : 0;
        if (this.taskList) this.taskList.detach();
        if (this._root) this._root.destroy();

        // Cinnamon may already draw a border and header around the content.
        const needsFrame = this.followSystemTheme && this.content.has_style_class_name("desklet");
        this._root = new St.BoxLayout({
            vertical: true,
            style_class: this.followSystemTheme ? "todoplus-themed" : "todoplus-custom"
        });
        if (needsFrame) this._root.add_style_class_name("desklet-with-borders");
        const padding = needsFrame ? "0.85em" : this.showDecorations ? "0.2em" : "1em";
        this._root.style = `spacing: ${this.theme.spacing}px; padding: ${padding};`;

        // Keep a single title, even when Cinnamon supplies its own header.
        const hasHeader = this.content.has_style_class_name("desklet-with-borders-and-header");
        const total = this.model.tasks.length;
        let counter = this.showCounter && total ? _("%d of %d done").format(this.model.doneCount, total) : "";
        if (this.followSystemTheme && !hasHeader) {
            this._addHeading(counter);
            counter = "";
        }

        if (this.toolbarEnabled) {
            this.toolbar = new Toolbar(this);
            this._root.add_actor(this.toolbar.actor);
        }
        this.taskList = new TaskList(this);
        this._root.add_actor(this.taskList.actor);
        this._addFooter(counter);
        this.setContent(this._root);
        this.taskList.updateScrollbar();

        if (this.editing) this.taskList.focusEntry();
        // The scroll range is known only after the new list has been laid out
        const list = this.taskList;
        Mainloop.idle_add(() => {
            if (!this._removed && this.taskList === list) {
                list.scrollPosition = scroll;
                list.scrollToEntry();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _addHeading(counter) {
        const heading = new St.BoxLayout({ style_class: "todoplus-heading" });
        const title = new St.Label({ text: this.headerText.trim() || _("TODO"), style_class: "todoplus-title" });
        heading.add(title, { expand: true, y_align: St.Align.MIDDLE, y_fill: false });
        if (counter) {
            const progress = new St.Label({ text: counter, style_class: "todoplus-progress" });
            heading.add(progress, { y_align: St.Align.MIDDLE, y_fill: false });
        }
        this._root.add_actor(heading);
    }

    _addFooter(counter) {
        const undo = this.model.undoCount;
        if (!counter && !undo) return;

        const footer = this.taskList.makeTextRow(counter);
        if (undo) {
            const button = new St.Button({
                style_class: "todoplus-undo",
                label: _("Undo delete (%d)").format(undo)
            });
            button.connect("clicked", () => this.undoRemove());
            footer.add_actor(button);
        }
        this._root.add_actor(footer);
    }

    _buildMenu() {
        const add = (label, action) => {
            const item = new PopupMenu.PopupMenuItem(label);
            item.connect("activate", action);
            this._menu.addMenuItem(item);
            return item;
        };
        add(_("Add new task"), () => this.addTask());
        const undo = add(_("Undo delete"), () => this.undoRemove());
        const clear = add(_("Remove completed tasks"), () => this.clearDone());
        const hide = new PopupMenu.PopupSwitchMenuItem(_("Hide completed tasks"), this.hideDone);
        hide.connect("toggled", (_item, state) => this.setHideDone(state));
        this._menu.addMenuItem(hide);

        this._menu.connect("open-state-changed", (_menu, open) => {
            if (!open) return;
            undo.setSensitive(this.model.undoCount > 0);
            clear.setSensitive(this.model.doneCount > 0);
            hide.setToggleState(this.hideDone);
        });
    }
}

function main(metadata, deskletId) {
    return new TodoPlusDesklet(metadata, deskletId);
}
