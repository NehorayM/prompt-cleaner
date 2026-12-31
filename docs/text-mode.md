# Text mode

A Claude Code plugin that removes fillers and repeats and keeps the prompt as text. It saves far less. Tested on 2.1.358. Older versions such as 2.1.284 also need `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1`.

Install once, then it runs in every session:

```bash
claude plugin marketplace add /path/to/prompt-cleaner
claude plugin install prompt-cleaner@prompt-cleaner
```

- Just type. Prompts under 200 characters are not touched.
- Start with `raw:` to send a prompt exactly as you typed it.
- Start with `max:` to squeeze one prompt with `telegraph`.
- Set `level` in the plugin options to change the default.

## Levels

Measured on 149 real Hebrew prompts, with Claude's own token counts. "Understood" is the share of requirements that Claude still understood in a sample of 24 prompts. The original prompts scored 98%.

| Level | Tokens saved | Understood |
|---|---|---|
| `safe` (default) | 2% | 98% |
| `strong` | 4% | 99% |
| `telegraph` | 42% | 82% |

Prompts full of fillers and repeats save more: one long spoken message saved 19% with `safe`.

`telegraph` turns Hebrew into short English keywords with a fixed word list. It can lose or twist a detail, so use it when a mistake is cheap.

Code, links, paths, flags, file names and quoted text are never changed.
