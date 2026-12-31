#!/usr/bin/python3
"""For a keyboard shortcut on GNOME: the selected text is replaced by an image of it, in place.

Copies the selection, turns it into an image, and only then deletes the text and pastes the image.
Keys go through GNOME's own org.gnome.Mutter.RemoteDesktop interface, open only while this runs.
"""
import fcntl
import os
import pathlib
import subprocess
import sys
import time

from gi.repository import Gio, GLib

CLI = pathlib.Path(__file__).resolve().parent.parent / 'cli.js'
CTRL, C, V, BACKSPACE = 29, 46, 47, 14  # evdev key codes, the same on every keyboard layout
MARK = 'prompt-cleaner: waiting for the selected text'
os.environ['PATH'] = os.path.expanduser('~/.local/bin') + ':' + os.environ.get('PATH', '/usr/bin:/bin')


def notify(title, text, ms=3000):
    subprocess.run(['notify-send', '-a', 'prompt-cleaner', '-t', str(ms), title, text], check=False)


def stop(text):
    notify('Not converted', text, 6000)
    sys.exit(1)


def read_clipboard():
    try:
        return subprocess.run(['xclip', '-selection', 'clipboard', '-o'], capture_output=True, timeout=2).stdout
    except subprocess.TimeoutExpired:
        return b''


def write_clipboard(data):
    subprocess.run(['xclip', '-selection', 'clipboard', '-i'], input=data, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)


class Keys:
    NAME = 'org.gnome.Mutter.RemoteDesktop'

    def __enter__(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION)
        self.path = self.call('/org/gnome/Mutter/RemoteDesktop', self.NAME, 'CreateSession')[0]
        self.session('Start')
        time.sleep(0.1)
        return self

    def __exit__(self, *_):
        self.session('Stop')

    def call(self, path, interface, method, args=None):
        return self.bus.call_sync(self.NAME, path, interface, method, args, None, Gio.DBusCallFlags.NONE, 3000).unpack()

    def session(self, method, args=None):
        return self.call(self.path, self.NAME + '.Session', method, args)

    def press(self, *codes):
        for code, is_down in [(c, True) for c in codes] + [(c, False) for c in reversed(codes)]:
            self.session('NotifyKeyboardKeycode', GLib.Variant('(ub)', (code, is_down)))
            time.sleep(0.015)


def copy_selection(keys):
    # Ctrl and Alt of the shortcut may still be held, which would spoil Ctrl+C, so try a few times.
    for _ in range(5):
        time.sleep(0.35)
        keys.press(CTRL, C)
        for _ in range(4):
            time.sleep(0.06)
            text = read_clipboard()
            if text and text != MARK.encode():
                return text
    return None


def main():
    # Holding the shortcut must not start it twice.
    lock = open(os.path.join(os.environ.get('XDG_RUNTIME_DIR', '/tmp'), 'prompt-cleaner.lock'), 'w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return
    old = read_clipboard()
    write_clipboard(MARK.encode())
    with Keys() as keys:
        if copy_selection(keys) is None:
            write_clipboard(old if not old.startswith(b'\x89PNG') else b'')
            stop('No text is selected. Select the prompt first, then press the shortcut.')
        result = subprocess.run(['node', str(CLI), 'clip', '--image'], capture_output=True, text=True)
        if result.returncode:
            stop((result.stderr or result.stdout).strip().splitlines()[-1])  # the text in the chat was not touched
        time.sleep(0.1)
        keys.press(BACKSPACE)
        time.sleep(0.1)
        keys.press(CTRL, V)
        time.sleep(0.1)
    notify('Prompt replaced by an image', result.stdout.strip())


if __name__ == '__main__':
    try:
        main()
    except (GLib.Error, OSError, subprocess.SubprocessError) as error:
        stop(str(error))
