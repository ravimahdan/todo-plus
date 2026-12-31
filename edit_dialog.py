#!/usr/bin/python3
"""Edit one task in a GTK window, which supports ibus/fcitx input methods.

Reads {"name", "due", "labels"} as JSON on stdin. Prints {"name", "due"} as
JSON when the user accepts, and prints nothing when they cancel.
"""
import datetime
import json
import sys

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, Gtk


def parse_due(text):
    for fmt, has_time in (("%Y-%m-%d %H:%M", True), ("%Y-%m-%d", False)):
        try:
            return datetime.datetime.strptime(text.strip().replace("T", " "), fmt), has_time
        except ValueError:
            pass
    return None, False


class EditDialog(Gtk.Dialog):
    def __init__(self, name, due, labels):
        super().__init__(title=labels.get("title", "Edit task"))
        self.set_default_size(420, -1)
        self.set_position(Gtk.WindowPosition.CENTER)
        self.set_keep_above(True)
        self.add_button(labels.get("cancel", "Cancel"), Gtk.ResponseType.CANCEL)
        self.ok_button = self.add_button(labels.get("ok", "Save"), Gtk.ResponseType.OK)
        self.ok_button.get_style_context().add_class("suggested-action")

        box = self.get_content_area()
        box.set_spacing(8)
        box.set_border_width(12)

        self.text = Gtk.TextView(wrap_mode=Gtk.WrapMode.WORD_CHAR, accepts_tab=False,
                                 left_margin=6, right_margin=6, top_margin=6, bottom_margin=6)
        self.text.connect("key-press-event", self.on_key)
        self.buffer = self.text.get_buffer()
        scroll = Gtk.ScrolledWindow(min_content_height=90, shadow_type=Gtk.ShadowType.IN)
        scroll.add(self.text)
        box.pack_start(scroll, True, True, 0)

        date, has_time = parse_due(due)
        self.due_check = Gtk.CheckButton(label=labels.get("due", "Due date"), active=date is not None)
        self.time_check = Gtk.CheckButton(label=labels.get("time", "At a set time"), active=has_time)
        shown = date or datetime.datetime.now()

        self.calendar = Gtk.Calendar()
        self.calendar.select_month(shown.month - 1, shown.year)
        self.calendar.select_day(shown.day)
        self.hour = Gtk.SpinButton.new_with_range(0, 23, 1)
        self.minute = Gtk.SpinButton.new_with_range(0, 59, 1)
        for spin in (self.hour, self.minute):
            spin.set_wrap(True)
            spin.set_numeric(True)
            spin.connect("output", self.two_digits)
        self.hour.set_value(shown.hour if has_time else 9)
        self.minute.set_value(shown.minute if has_time else 0)

        time_row = Gtk.Box(spacing=6)
        for widget in (self.time_check, self.hour, Gtk.Label(label=":"), self.minute):
            time_row.pack_start(widget, False, False, 0)
        for widget in (self.due_check, self.calendar, time_row):
            box.pack_start(widget, False, False, 0)

        self.time_row = time_row
        self.due_check.connect("toggled", self.update)
        self.time_check.connect("toggled", self.update)
        self.buffer.connect("changed", self.update)
        self.buffer.set_text(name)
        self.update()
        self.text.grab_focus()
        self.show_all()

    @staticmethod
    def two_digits(spin):
        spin.set_text("%02d" % spin.get_value_as_int())
        return True

    def on_key(self, view, event):
        # The input method goes first: Enter may be confirming a composed word
        if view.im_context_filter_keypress(event):
            return True
        if event.keyval in (Gdk.KEY_Return, Gdk.KEY_KP_Enter) and not event.state & Gdk.ModifierType.SHIFT_MASK:
            if self.ok_button.get_sensitive():
                self.response(Gtk.ResponseType.OK)
            return True
        return False

    def get_name_text(self):
        return self.buffer.get_text(*self.buffer.get_bounds(), False).strip()

    def update(self, *_args):
        due, timed = self.due_check.get_active(), self.time_check.get_active()
        self.calendar.set_sensitive(due)
        self.time_row.set_sensitive(due)
        self.hour.set_sensitive(timed)
        self.minute.set_sensitive(timed)
        self.ok_button.set_sensitive(bool(self.get_name_text()))

    def get_due(self):
        if not self.due_check.get_active():
            return ""
        year, month, day = self.calendar.get_date()
        due = "%04d-%02d-%02d" % (year, month + 1, day)
        if self.time_check.get_active():
            for spin in (self.hour, self.minute):
                spin.update()
            due += " %02d:%02d" % (self.hour.get_value_as_int(), self.minute.get_value_as_int())
        return due


def main():
    task = json.load(sys.stdin)
    dialog = EditDialog(task.get("name", ""), task.get("due", ""), task.get("labels", {}))
    if dialog.run() == Gtk.ResponseType.OK:
        json.dump({"name": dialog.get_name_text(), "due": dialog.get_due()}, sys.stdout)


if __name__ == "__main__":
    main()
