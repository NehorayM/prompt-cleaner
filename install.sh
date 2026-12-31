#!/bin/sh
# Adds the `prompt-cleaner` command and, on GNOME, the Ctrl+Alt+V shortcut. No sudo, nothing is downloaded.
# ./install.sh            install
# ./install.sh --remove   undo
set -eu
here=$(cd "$(dirname "$0")" && pwd -P)
link="$HOME/.local/bin/prompt-cleaner"
keys=org.gnome.settings-daemon.plugins.media-keys
path=/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/prompt-cleaner/
shortcut='<Control><Alt>v'

has() { command -v "$1" >/dev/null 2>&1; }
is_gnome() { has gsettings && gsettings list-schemas | grep -qx "$keys"; }
# The list of custom shortcuts without ours, as 'a', 'b'
others() { gsettings get "$keys" custom-keybindings | grep -o "'[^']*'" | grep -vF "'$path'" | paste -sd, - || true; }

if [ "${1:-}" = --remove ]; then
  if [ -L "$link" ]; then rm "$link"; fi
  if is_gnome; then
    gsettings set "$keys" custom-keybindings "[$(others)]"
    gsettings reset-recursively "$keys.custom-keybinding:$path"
  fi
  echo 'Removed.'
  exit
fi

if ! has node || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=2?0:1)'; then
  echo 'Node.js 22.2 or newer is needed: https://nodejs.org' >&2
  exit 1
fi
if [ -e "$link" ] && [ "$(readlink -f "$link")" != "$here/cli.js" ]; then
  echo "$link already exists and is something else. Nothing was changed." >&2
  exit 1
fi
mkdir -p "$HOME/.local/bin"
ln -sf "$here/cli.js" "$link"
echo 'Command:  prompt-cleaner claude'
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "          Add $HOME/.local/bin to your PATH first." ;; esac

if ! is_gnome; then
  echo 'Shortcut: not set, this is not GNOME. See "Keyboard shortcut" in the README.'
  exit
fi
missing=
for tool in xclip notify-send; do has "$tool" || missing="$missing $tool"; done
/usr/bin/python3 -c 'from gi.repository import Gio' 2>/dev/null || missing="$missing python3-gi"
if [ -n "$missing" ]; then
  echo "Shortcut: not set. Install these and run again:$missing" >&2
  exit 1
fi
if gsettings list-recursively | grep -iF "'$shortcut'" | grep -qvF prompt-cleaner; then
  echo 'Shortcut: not set, Ctrl+Alt+V is already used by something else.' >&2
  exit 1
fi
list=$(others)
gsettings set "$keys.custom-keybinding:$path" name 'Prompt Cleaner: text to image'
gsettings set "$keys.custom-keybinding:$path" command "$here/scripts/shortcut.py"
gsettings set "$keys.custom-keybinding:$path" binding "$shortcut"
gsettings set "$keys" custom-keybindings "[${list:+$list, }'$path']"
echo 'Shortcut: Ctrl+Alt+V turns the selected text into an image'
