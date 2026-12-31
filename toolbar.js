const St = imports.gi.St;
const Tooltips = imports.ui.tooltips;

const { _ } = require("./i18n");

/** Row of buttons that act on the list or on the selected tasks. */
class Toolbar {
    constructor(desklet) {
        this.desklet = desklet;
        this._selectionButtons = [];

        const th = desklet.theme.toolbar;
        this.actor = new St.BoxLayout({ style_class: "todoplus-toolbar" });
        if (!desklet.followSystemTheme) {
            this.actor.style = `background-color: ${th.background}; color: ${th.color};`
                + `border: ${th.borderWidth}px solid ${th.borderColor};`;
        }

        this._addButton("list-add-symbolic", _("Add new task"), () => desklet.addTask());
        this._addButton("document-edit-symbolic", _("Edit selected tasks"), tasks => desklet.editInDialog(tasks), true);
        this._addButton("checkbox-checked-symbolic", _("Mark selected tasks as done or not done"),
            tasks => desklet.toggleFlag(tasks, "done"), true);
        this._addButton("xapp-favorite-symbolic", _("Mark selected tasks as important or not important"),
            tasks => desklet.toggleFlag(tasks, "important"), true);
        this._addButton("go-up-symbolic", _("Move selected tasks up"), tasks => desklet.moveTasks(tasks, -1), true);
        this._addButton("go-down-symbolic", _("Move selected tasks down"), tasks => desklet.moveTasks(tasks, 1), true);
        this._addButton("list-remove-symbolic", _("Remove selected tasks"),
            tasks => desklet.removeTasks(tasks, desklet.confirmToolbarDelete), true);
        this._addButton(desklet.hideDone ? "view-conceal-symbolic" : "view-reveal-symbolic",
            desklet.hideDone ? _("Show completed tasks") : _("Hide completed tasks"),
            () => desklet.setHideDone(!desklet.hideDone));

        this.update();
    }

    _addButton(iconName, tooltip, action, needsSelection = false) {
        const button = new St.Button({ style_class: "todoplus-toolbar-button" });
        button.set_child(new St.Icon({
            icon_name: iconName,
            icon_type: St.IconType.SYMBOLIC,
            icon_size: this.desklet.theme.toolbar.iconSize
        }));
        button.connect("clicked", () => {
            const tasks = this.desklet.model.selected;
            if (!needsSelection || tasks.length > 0) action(tasks);
        });
        if (needsSelection) this._selectionButtons.push(button);
        if (this.desklet.toolbarTooltips) new Tooltips.Tooltip(button, tooltip);
        // Share the full width evenly
        this.actor.add(button, { expand: true, x_fill: false });
    }

    /** Dim the buttons that need a selection while nothing is selected. */
    update() {
        const active = this.desklet.model.selected.length > 0;
        this._selectionButtons.forEach(button => button.set_opacity(active ? 255 : 110));
    }
}

module.exports = { Toolbar };
