# Changelog

## 1.0.0 - 2026-12-25

First version, based on TODO Desklet 1.1.1 by NotSirius-A.

### Added

- Undo for deleted tasks
- Due dates and reminders
- Move tasks up and down, and show important tasks first
- Hide or remove completed tasks, and a "3 of 8 done" counter
- Scrolling when the list is taller than a set height
- A new task can be typed straight away

### Changed

- The toolbar spans the full width of the desklet
- All text uses the task font and shares one left edge

### Fixed

- "Reverse order" shuffled the tasks on every redraw
- Loading the list wrote partial lists to disk
- The edit window failed on names with quotes, blanked one-character names, and could lose edits
- The "Add some tasks" hint was saved as a real task
- Changes in the settings window needed an "Update" click
- Image files did not work as task icons
- Toolbar texts could not be translated
