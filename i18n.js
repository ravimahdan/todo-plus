const Gettext = imports.gettext;
const GLib = imports.gi.GLib;

const UUID = "todo-plus@local";

const userData = GLib.get_home_dir() + "/.local/share";
const localInstall = GLib.file_test(userData + "/cinnamon/desklets/" + UUID, GLib.FileTest.IS_DIR);
Gettext.bindtextdomain(UUID, (localInstall ? userData : "/usr/share") + "/locale");

// Look in this desklet's translations first, then in Cinnamon's
function _(text) {
    const translated = Gettext.dgettext(UUID, text);
    return translated !== text ? translated : Gettext.gettext(text);
}

module.exports = { _ };
