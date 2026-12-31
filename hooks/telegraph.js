// Rewrites Hebrew as short English keywords. Fixed word list and grammar rules, no model.
import { PHRASES, VERBS, WORDS } from './he-en.js'

const table = text => {
  const map = new Map()
  for (const entry of text.replace(/\n/g, '').split(';')) {
    const at = entry.indexOf('=')
    // A form that ends with _ is a second meaning that only documents the choice.
    for (const form of entry.slice(at + 1).split(/ +/)) {
      if (form && !form.endsWith('_') && !map.has(form)) map.set(form, entry.slice(0, at).replace(/_+$/, ''))
    }
  }
  return map
}
const words = table(WORDS)
const verbs = table(VERBS)
const phrases = PHRASES.replace(/\n/g, '').split(';')
  .flatMap(e => e.split('=')[1].split('|').map(p => [p.trim().split(' '), e.split('=')[0]]))
  .sort((a, b) => b[0].length - a[0].length)
const phraseStart = new Map()
for (const p of phrases) phraseStart.set(p[0][0], [...(phraseStart.get(p[0][0]) ?? []), p])

const FINAL = { כ: 'ך', מ: 'ם', נ: 'ן', פ: 'ף', צ: 'ץ' }
const close = s => s.replace(/[כמנפצ]$/, c => FINAL[c])
const CLITIC = { ו: 'and', ב: 'in', ל: 'to', מ: 'from', כ: 'as', ש: '', ה: '' }
const PAST = /^(.{2,})(תי|נו|תם)$/

const NUMBER = /^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|not|no|don't|without)$/
function noun(w) {
  const m = /^(.{3,}?)(ים|ות|יו|יה|ה|ת|י|ך|ו|ם|נו)$/.exec(w)
  if (!m) return
  for (const base of [close(m[1]), m[1] + 'ה', m[1]]) if (words.get(base) && !NUMBER.test(words.get(base))) return words.get(base)
}

function verb(w) {
  // A two letter stem fits too many words, so it counts only as the whole word.
  const at = s => (s.length > 2 || s === w ? verbs.get(s) ?? verbs.get(close(s)) : undefined)
  const short = s => verbs.get(s)
  const past = PAST.exec(w)
  if (past && short(past[1])) return { תי: 'I did ', נו: 'we did ', תם: 'you did ' }[past[2]] + short(past[1])
  const you = /^(.{2,})ת$/.exec(w)
  const base = s => at(s) ?? (/^(.{2,})[ויה]$/.test(s) ? at(s.slice(0, -1)) : undefined)
  if ('תינאלמ'.includes(w[0]) && w.length > 2) {
    const g = base(w.slice(1))
    if (g) return (w[0] === 'א' ? "I'll " : w[0] === 'נ' ? "we'll " : '') + g
  }
  const g = base(w) ?? (/(ים|ות)$/.test(w) ? at(w.slice(0, -2)) : undefined)
  if (g) return g
  // A final ת is far more often a feminine form than "you did".
  if (you && you[1].length > 3 && at(you[1])) return at(you[1])
}

// One typo is forgiven in a long word, only when exactly one known word fits.
const byLength = new Map()
for (const w of words.keys()) if (w.length > 4) byLength.set(w.length, [...(byLength.get(w.length) ?? []), w])
const typos = new Map()
function typo(w) {
  if (w.length < 6) return
  if (typos.has(w)) return typos.get(w)
  const found = new Set()
  for (const n of [w.length - 1, w.length, w.length + 1]) {
    for (const known of byLength.get(n) ?? []) if (isOneEdit(w, known)) found.add(words.get(known))
  }
  const hit = found.size === 1 && !NUMBER.test([...found][0]) ? [...found][0] : undefined
  typos.set(w, hit)
  return hit
}
function isOneEdit(a, b) {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

/** Gloss of one Hebrew word, or undefined when the list does not know it. */
export function gloss(word) {
  const w = word.replace(/[׳]/g, "'").replace(/[״"]/g, '')
  return known(w) ?? typo(w)
}

function known(w) {
  if (words.has(w)) return words.get(w)
  // "ש" and "ו" in front of a listed word beat a guessed verb: "saving" is not "that converts".
  if (/^[וש]/.test(w) && w.length > 3 && words.has(w.slice(1))) return [CLITIC[w[0]], words.get(w.slice(1))].filter(Boolean).join(' ')
  const youDid = /^ש(.{2,})ת$/.exec(w)
  if (youDid && verbs.has(youDid[1])) return `you did ${verbs.get(youDid[1])}`
  const direct = verb(w)
  if (direct) return direct
  const plain = noun(w)
  if (plain) return plain
  if (!(w[0] in CLITIC) || (w.length < 4 && !words.has(w.slice(1)))) return
  const rest = known(w.slice(1))
  if (rest === undefined) return
  return [CLITIC[w[0]], rest].filter(Boolean).join(' ')
}

export function telegraph(text) {
  const unknown = []
  const lines = text.split('\n').map(line => {
    const tokens = line.match(/[א-ת]+(?:['"׳״][א-ת]+)*'?|[^\sא-ת]+|\s+/g)?.filter(t => t.trim()) ?? []
    const out = []
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]
      if (!/^[א-ת]/.test(t)) { out.push(t); continue }
      const hit = matchPhrase(tokens, i)
      if (hit) { out.push(...hit.out); i += hit.length - 1; continue }
      const g = gloss(t)
      // An English word glued by a hyphen keeps its preposition: "ב-Terraform".
      const next = tokens[i + 1]
      if (g === undefined) { unknown.push(t); out.push(t) } else if (g) out.push(g)
      if (t.length === 1 && next?.startsWith('-')) tokens[i + 1] = next.slice(1)
    }
    return polish(out.join(' '))
  })
  return { text: lines.join('\n').replace(/\n{2,}/g, '\n').trim(), unknown }
}

function matchPhrase(tokens, i) {
  for (const lead of ['', 'ו', 'ש']) {
    if (!tokens[i].startsWith(lead)) continue
    const first = tokens[i].slice(lead.length)
    for (const [parts, to] of phraseStart.get(first) ?? []) {
      const last = parts.length - 1
      const isOpen = parts[last].length === 1 // "until that": the last letter is glued to the next word
      const fits = parts.every((p, k) => k === 0 || (isOpen && k === last ? tokens[i + k]?.startsWith(p) && tokens[i + k].length > 2 : tokens[i + k] === p))
      if (!fits || (isOpen && words.get(tokens[i + last]))) continue
      const out = [lead === 'ו' ? 'and' : '', to].filter(Boolean)
      if (!isOpen) return { out, length: parts.length }
      const g = gloss(tokens[i + last].slice(1))
      if (g !== undefined) return { out: [...out, g].filter(Boolean), length: parts.length }
    }
  }
}

const polish = s => s
  .replace(/\bI (?=(?:I |I'll|want|need|don't|dunno|can't|think))/g, '')
  .replace(/\bwe (?=we)/g, '')
  .replace(/\b(?:and )+(?=and\b)/g, '')
  .replace(/ ?, ?(?=and\b)/g, ' ')
  .replace(/ +([,.!?:;)])/g, '$1')
  .replace(/([.?!])(?:\s*[,.?!])+/g, '$1')
  .replace(/^(?:and|so|but)?[ ,.]+|[ ,.]+$/g, '')
  .replace(/\b(\w+)(?: \1\b)+/gi, '$1')
  .replace(/ {2,}/g, ' ')
