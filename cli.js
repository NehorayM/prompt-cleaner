#!/usr/bin/env node
// prompt-cleaner claude ...  start Claude Code, Hebrew prompts are sent as images
// prompt-cleaner            read stdin, print the clean prompt
// prompt-cleaner clip       clean the text that is on the clipboard
// prompt-cleaner clip --image  turn the clipboard text into an image, for Claude Desktop or ChatGPT
// Options: --strong, --max, --stats
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clean, estimateTokens } from './hooks/engine.js'

const args = process.argv.slice(2)
const level = args.includes('--max') ? 'telegraph' : args.includes('--strong') ? 'strong' : 'safe'

const CLIPBOARD = {
  darwin: [['pbpaste'], ['pbcopy']],
  win32: [
    ['powershell', '-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw'],
    ['powershell', '-NoProfile', '-Command', '[Console]::InputEncoding=[Text.Encoding]::UTF8; Set-Clipboard ([Console]::In.ReadToEnd())'],
  ],
  linux: [['xclip', '-selection', 'clipboard', '-o'], ['xclip', '-selection', 'clipboard', '-i']],
}

const PASTE_IMAGE = {
  darwin: f => ['osascript', '-e', `set the clipboard to (read (POSIX file "${f}") as «class PNGf»)`],
  win32: f => ['powershell', '-NoProfile', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; [Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile('${f}'))`],
  linux: f => ['xclip', '-selection', 'clipboard', '-t', 'image/png', '-i', f],
}

function run([command, ...rest], input) {
  // xclip keeps running to own the clipboard, so its output must not be piped.
  const stdio = input === undefined ? ['ignore', 'pipe', 'ignore'] : ['pipe', 'ignore', 'ignore']
  return execFileSync(command, rest, { input, stdio, encoding: 'utf8' })
}

if (args[0] === 'claude') {
  const { startProxy } = await import('./image/proxy.js')
  const { url, stats } = await startProxy(process.env.ANTHROPIC_BASE_URL)
  // Claude Code turns tool search off behind a proxy, which would load every tool up front.
  const env = { ENABLE_TOOL_SEARCH: 'true', ...process.env, ANTHROPIC_BASE_URL: url }
  const child = spawn(process.env.PROMPT_CLEANER_CLAUDE ?? 'claude', args.slice(1), { stdio: 'inherit', env })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => signal === 'SIGTERM' && child.kill(signal))
  child.on('error', e => { console.error(`Could not start claude: ${e.message}`); process.exit(1) })
  child.on('exit', code => {
    if (stats.before) console.error(`prompt-cleaner: prompts sent as images cost about ${Math.round(100 - (100 * stats.after) / stats.before)}% fewer tokens`)
    process.exit(code ?? 1)
  })
} else if (args.includes('clip')) {
  const [read, write] = CLIPBOARD[process.platform] ?? CLIPBOARD.linux
  const text = run(read)
  if (args.includes('--image')) {
    const { render } = await import('./image/render.js')
    const image = render(text)
    if (!image) { console.error(`Cannot draw the copied text: "${text.trim().slice(0, 40)}" (${text.trim().length} characters). It may hold an emoji or be too long. The clipboard was not changed.`); process.exit(1) }
    const folder = mkdtempSync(join(tmpdir(), 'prompt-cleaner-'))
    const file = join(folder, 'prompt.png')
    writeFileSync(file, image.png, { mode: 0o600 })
    run((PASTE_IMAGE[process.platform] ?? PASTE_IMAGE.linux)(file), '')
    rmSync(folder, { recursive: true })
    console.log(`Image ready to paste: about ${estimateTokens(text)} -> ${image.tokens} tokens`)
    process.exit()
  }
  const result = clean(text, { level })
  if (result.saved) run(write, result.text)
  console.log(`about ${result.before} -> ${result.after} tokens, ${result.saved}% less`)
} else {
  const result = clean(readFileSync(0, 'utf8'), { level })
  process.stdout.write(result.text)
  if (args.includes('--stats')) console.error(`\nabout ${result.before} -> ${result.after} tokens, ${result.saved}% less`)
}
