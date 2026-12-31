# TODO Plus

A TODO list on your Cinnamon desktop. It is based on the
[TODO Desklet](https://github.com/linuxmint/cinnamon-spices-desklets/tree/master/todo%40NotSirius-A)
by NotSirius-A and keeps its look and theme settings.

![TODO Plus with six example tasks, a selected task, due dates and two completed items](docs/demo.png)

*Sample tasks with due dates, a selection and a completion count.*

## Use

| To do this | Do that |
| --- | --- |
| Add a task | Click **+** and type |
| Edit a task | Left-click its text. Enter saves, Shift+Enter starts a new line, Escape cancels |
| Mark a task done | Left-click its icon |
| Select tasks for the toolbar | Right-click them |
| Delete a task | Middle-click it. **Undo delete** appears below the list |
| Set a due date | Select the task, then click the pencil button |
| Reorder tasks | Select them, then click the up or down button |
| Hide completed tasks | Click the eye button |

Right-click the edge of the desklet for its menu, which can also remove all completed tasks.

- Tasks move only within their group. For example, a done task cannot move above an open one
  while "Group tasks by done and not done" is on.
- Deleted tasks can be restored until Cinnamon restarts.
- A task with a date and no time gives a reminder at 9:00 on that day. You can change the hour.
- Use the pencil button to type with ibus or fcitx.

## Appearance

The task list, toolbar and editor use Cinnamon’s theme. Each task has a border, and important tasks are bold. Change the title under **Preferences → Desklet decorations → Desklet header**. Disable **Follow the Cinnamon theme** under **Theme → Layout** to use your saved custom font, colors and borders.

## Install

The edit dialog requires Python 3, PyGObject and GTK 3. Install `gettext` before running the installer to include the bundled translations.

Download and extract the [source archive](https://github.com/ravimahdan/todo-plus/archive/refs/heads/main.zip) or clone the repository. Open a terminal in the project directory and choose **one** installation method.

### Current user

```bash
bash install.sh --user
```

This copies the desklet to `~/.local/share/cinnamon/desklets/todo-plus@local`. No administrator privileges are needed.

### All users

```bash
sudo bash install.sh --system
```

This copies the desklet to `/usr/share/cinnamon/desklets/todo-plus@local`. Each user enables it separately and keeps their own settings.

### Enable and update

Open **System Settings → Desklets → Manage**, select **TODO Plus** and click **+**. If it is missing, sign out and back in.

To update, rerun the same command from the new version and sign out and back in. If you previously installed a symbolic link, move the link aside first. Avoid keeping both a user and a system copy.

## Develop

`todoModel.js` holds the task logic and has no Cinnamon imports. Test it with `node --test tests/`.
`desklet.js` holds state and actions, `taskList.js` and `toolbar.js` draw, and `edit_dialog.py` is the edit window.

## More for Cinnamon

- [Arc Deck](https://github.com/ravimahdan/arc-deck): a start menu that shows all your apps at once
- [Arclight](https://github.com/ravimahdan/arclight): a calm theme, dark or light, in six accent colours
- [System Dashboard](https://github.com/ravimahdan/system-dashboard): CPU, GPU, memory, network and drives on the desktop
- [Per-monitor brightness](https://github.com/ravimahdan/per-monitor-brightness): a brightness slider for each monitor

## Licence

GPL, see `COPYING`.
