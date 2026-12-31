# Prompt Cleaner

**עברית: [המדריך המלא](README.he.md)**

Send long Hebrew prompts to Claude for about 75% fewer tokens, without deleting a word.

Hebrew costs about 0.7 token per letter. An image costs one token per 28x28 pixels, whatever is written in it. So the tool draws your prompt as a small, dense image, and Claude reads it from there.

Plain code with fixed rules: no AI, no extra API key, no npm packages. The drawing happens on your computer.

## Install

You need [Node.js](https://nodejs.org) 22.2 or newer.

```bash
git clone https://github.com/NehorayM/prompt-cleaner.git
cd prompt-cleaner
./install.sh
```

This adds the `prompt-cleaner` command. On GNOME (Ubuntu, Fedora) it also adds the Ctrl+Alt+V shortcut, which needs `xclip`, `notify-send` and `python3-gi`. To undo everything: `./install.sh --remove`.

## Claude Desktop

1. Write your prompt in the chat box and select it (Ctrl+A).
2. Press **Ctrl+Alt+V** and let go.
3. The text is replaced by an image. Press Enter to send.

If the text cannot be converted, it stays in the chat and a notification says why.

## Claude Code (terminal)

```bash
prompt-cleaner claude
```

Type and press Enter as usual. You still see your own text. When you leave, the tool prints how much it saved.

- Paths, links, code, emails and file names are sent as text too, so they stay exact.
- Start with `raw:` to send one prompt as plain text.
- Opus 5.6 gets images from 80 characters, Sonnet 5.6 from 200. Haiku and other models always get plain text.
- `PROMPT_CLEANER_MIN=0 prompt-cleaner claude` converts shorter prompts on Opus too. See the results first.

## Other systems

| System | Command | Shortcut |
|---|---|---|
| Linux, GNOME | Tested | Ctrl+Alt+V replaces the text in place |
| Linux, other desktops | Should work, not tested | Bind a key to `scripts/shortcut.sh`: cut, press, paste |
| macOS, Windows | Written, not tested on a real clipboard | Bind a key to `node cli.js clip --image`: cut, press, paste |

## Does it work?

Real Hebrew prompts, Opus 5.6, tokens counted by Claude. Another model compared what Claude understood with the original, once from text and once from the image.

| Prompt length | Prompts | Tokens saved | Understood wrong, text | Understood wrong, image |
|---|---|---|---|---|
| 200+ characters | 10 | 75% | 1 | 1 |
| 80-199 | 10 | 77% | 0 | 2 |
| 10-79 (off by default) | 100 | 70% | 4 | 10 |

The samples of long prompts are small. Use it for long prompts, and read the answer before you act on it.

## Limits

- **It lowers the cost of your prompt, not the whole bill.** In Claude Code most tokens are the system prompt, files and command output. In the setup we measured, typed prompts were about 1.5% of the cost.
- Claude can misread a word, most often in short prompts.
- With the shortcut, paths and links are only in the image. Add them as text when they must be exact.
- Emoji and scripts other than Hebrew and English are not drawn.
- The savings depend on how Claude prices images today. That can change.
- ChatGPT counts image tokens differently and was not measured.

## Privacy

`prompt-cleaner claude` runs a small go-between on `127.0.0.1` while Claude Code is open. It talks only to the Claude API and stores no text. It keeps short digests in `~/.cache/prompt-cleaner`, because Claude refuses a conversation whose earlier messages changed.

## License

Free for personal use, nonprofits, schools, and companies with fewer than 100 people **and** less than 1,000,000 USD in yearly revenue. Larger companies need a paid license: see [COMMERCIAL.md](COMMERCIAL.md) and [LICENSE.md](LICENSE.md).

The source is open to read and change, but this is not an "open source" license in the OSI sense, because it limits who may use it for free.

## Development

`npm test` runs the tests. `scripts/make-font.py` rebuilds the letters. An older mode that shortens the text itself is described in [docs/text-mode.md](docs/text-mode.md).
