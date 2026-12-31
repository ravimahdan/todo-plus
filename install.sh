#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 022

case "${1:-}" in
    --user) base="$HOME/.local/share" ;;
    --system) base="/usr/share" ;;
    *) echo "Usage: bash install.sh --user | sudo bash install.sh --system" >&2; exit 2 ;;
esac

uuid="todo-plus@local"
target="${DESTDIR:-}$base/cinnamon/desklets/$uuid"
if [[ -L "$target" ]]; then
    echo "Move the existing symbolic link aside before installing: $target" >&2
    exit 1
fi

files=(
    metadata.json settings-schema.json stylesheet.css icon.png
    desklet.js edit_dialog.py i18n.js taskList.js todoModel.js toolbar.js COPYING
)
for file in "${files[@]}"; do
    install -Dm644 -- "$file" "$target/$file"
done

# Compile the bundled translations when gettext is available.
if command -v msgfmt >/dev/null; then
    for catalog in po/*.po; do
        language=$(basename "$catalog" .po)
        locale_dir="${DESTDIR:-}$base/locale/$language/LC_MESSAGES"
        mkdir -p -- "$locale_dir"
        msgfmt --check "$catalog" -o "$locale_dir/$uuid.mo"
    done
else
    echo "Translations skipped. Install gettext and rerun to include them." >&2
fi

printf 'Installed %s in %s\n' "$uuid" "$target"
