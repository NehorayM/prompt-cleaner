#!/bin/sh
# For a keyboard shortcut on Linux: turns the copied text into an image and shows the result on screen.
PATH="$HOME/.local/bin:$PATH"
here=$(dirname "$(readlink -f "$0")")
if message=$(node "$here/../cli.js" clip --image 2>&1); then
  notify-send -a prompt-cleaner -t 3000 'Ready to paste' "$message"
else
  notify-send -a prompt-cleaner -t 6000 'Not converted' "$(printf %s "$message" | tail -n 1)"
  exit 1
fi
