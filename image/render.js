// Draws text as a small dense PNG. Claude bills an image by size, one token per 28x28 pixels,
// so Hebrew text costs far less as a picture than as letters.
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { FONTS } from './font.js'

const PATCH = 28
const START = 14 // empty pixels before the first letter of a line: at the very edge it is often misread
const END = 2
const fonts = FONTS.map(f => ({ ...f, pixels: inflateSync(Buffer.from(f.pixels, 'base64')) }))
const REPLACE = { '\t': '  ', '\u00a0': ' ', '\u200e': '', '\u200f': '', '\u202a': '', '\u202b': '', '\u202c': '', '\ufeff': '', '\r': '', '‑': '-', '−': '-' }
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' }
const HEBREW = /[א-ת]/
const LATIN = /[A-Za-z0-9]/

const advance = (font, c) => (c === ' ' ? font.space : font.glyphs[c][2])

function wrap(font, text, width) {
  const measure = s => { let w = 0; for (const c of s) w += advance(font, c); return w }
  const lines = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    let used = 0
    for (let word of paragraph.split(/ +/).filter(Boolean)) {
      let size = measure(word)
      if (used && used + font.space + size <= width) { line += ' ' + word; used += font.space + size; continue }
      if (used) lines.push([line, paragraph])
      while (size > width) {
        let n = word.length
        while (n > 1 && measure(word.slice(0, n)) > width) n--
        lines.push([word.slice(0, n), paragraph])
        lines.isBroken = true
        word = word.slice(n)
        size = measure(word)
      }
      line = word
      used = size
    }
    if (line) lines.push([line, paragraph])
  }
  return lines
}

// Visual order of one line. In a right to left line, Latin and digits keep their own direction.
function visual(line, isRtl) {
  const chars = [...line]
  const kind = chars.map(c => (HEBREW.test(c) ? 'R' : LATIN.test(c) ? 'L' : 'N'))
  for (let i = 0; i < kind.length; i++) {
    if (kind[i] !== 'N') continue
    let end = i
    while (end < kind.length && kind[end] === 'N') end++
    const before = i ? kind[i - 1] : undefined
    const side = before === kind[end] && before ? before : isRtl ? 'R' : 'L'
    kind.fill(side, i, end)
    // "/etc", "--flag" and "`x" belong to the Latin word they touch, but the hyphen of "ה-UX" does not.
    if (isRtl && kind[end] === 'L' && (before !== 'R' || chars[i] === ' ')) for (let k = end - 1; k >= i && /[/~.\-_`@$#\\]/.test(chars[k]); k--) kind[k] = 'L'
    // A closing "%" or backtick stays on the Latin word before it.
    if (isRtl && before === 'L') for (let k = i; k < end && /[%`°]/.test(chars[k]); k++) kind[k] = 'L'
    i = end - 1
  }
  const runs = []
  chars.forEach((c, i) => (i && kind[i] === kind[i - 1] ? runs.at(-1).chars.push(c) : runs.push({ kind: kind[i], chars: [c] })))
  const drawn = runs.map(r => (r.kind === 'R' ? r.chars.reverse().map(c => MIRROR[c] ?? c) : r.chars))
  return (isRtl ? drawn.reverse() : drawn).flat()
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

/** { png, tokens } for the text, or undefined when a character has no glyph (an emoji, another script). */
export function render(input) {
  const text = [...input].map(c => REPLACE[c] ?? c).join('').trim()
  for (const c of text) if (c !== ' ' && c !== '\n' && !fonts[0].glyphs[c]) return
  // Fewest tokens first. Among equal sizes the largest letters win, since the space is paid for anyway, then the widest image.
  let best
  for (const font of fonts) for (let columns = 2; columns <= 54; columns++) {
    const lines = wrap(font, text, columns * PATCH - START - END)
    const rows = Math.ceil((lines.length * font.height) / PATCH)
    // A word is cut only when even the widest image cannot hold it.
    if (lines.isBroken && columns < 54) continue
    if (rows <= 54 && (!best || columns * rows <= best.tokens)) best = { tokens: columns * rows, columns, rows, lines, font }
  }
  if (!best || best.tokens > 2400) return
  const { font } = best
  const width = best.columns * PATCH
  const height = best.rows * PATCH
  const raw = Buffer.alloc((width + 1) * height, 255)
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0
  best.lines.forEach(([line, paragraph], row) => {
    const isRtl = HEBREW.test(paragraph)
    let x = isRtl ? width - START - [...line].reduce((w, c) => w + advance(font, c), 0) : START
    for (const c of visual(line, isRtl)) {
      if (c !== ' ') {
        const [at, w, , pad] = font.glyphs[c]
        const left = Math.round(x) - pad
        for (let gy = 0; gy < font.height; gy++) for (let gx = 0; gx < w; gx++) {
          const px = left + gx
          const py = row * font.height + gy
          if (px < 0 || px >= width || py >= height) continue
          const i = py * (width + 1) + 1 + px
          raw[i] = Math.max(0, raw[i] - font.pixels[at + gy * w + gx])
        }
      }
      x += advance(font, c)
    }
  })
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits per pixel, grayscale
  const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
  return { png, tokens: best.tokens }
}
