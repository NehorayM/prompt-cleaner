// Deterministic prompt cleaner. No network, no model, no dependencies.
import { telegraph } from './telegraph.js'

const L = 'א-תA-Za-z0-9_\uE000-\uF8FF'
const word = (s, flags = 'g') => new RegExp(`(?<![${L}])(?:${s})(?![${L}])`, flags)

// Text that must survive byte for byte.
const PROTECT = [
  /```[\s\S]*?(?:```|$)/g,
  /`[^`\n]+`/g,
  /\bhttps?:\/\/[^\s<>"')]+/g,
  /[\w.+-]+@[\w-]+\.[\w.]+/g,
  /(?<![\wא-ת])["“][^"“”\n]{2,300}["”](?![\wא-ת])/g,
  /(?<![\wא-ת])(?:~|\.{1,2}|[A-Za-z]:)?[\\/][\w.\-\\/]+/g,
  /(?<![\wא-ת])@[\w./-]+/g,
  /(?<![\wא-ת])--?[A-Za-z][\w-]*(?:=\S+)?/g,
  /\b[\w-]+(?:\/[\w.-]+)+\b/g,
  /\b[\w-]+\.[A-Za-z]{1,5}\b/g,
]

const FILLERS = [
  // Hebrew
  'ו?כאילו', 'או?קיי+', 'אוקי', 'אהה+', 'אממ+', 'יאללה', 'בבאללה', 'ו?נגיד', 'ממש', 'באמת',
  'איזשהו', 'איזושהי', 'איזשהי', 'איזשהם', 'בסופו של דבר', 'מה שנקרא',
  'כזאת או אחרת', 'כזה או אחר', 'ו?כל השטויות האלה', 'ו?את כל הדברים האלה', 'ו?כל הדברים האלה',
  'כפי שאתה רואה', 'כמו שאתה רואה', 'אתה מבין', 'אתה יודע', 'אני אגיד לך מה הבעיה', 'תשמע',
  // English
  'basically', 'literally', 'honestly', 'you know', 'i mean', 'kind of', 'sort of', 'um+', 'uh+',
]
const REWRITES = [
  // A tag question closes a statement: "it works, ok?" is not a question.
  [/[ ,]+(?:או?קיי+|אוקי|בסדר|סבבה)\s*\?/g, '.'],
  [word('ב?איזו?שה[יו] צורה(?: כזאת או אחרת)?'), ''],
  [word('אני (?:רוצה|צריך|מבקש) ש(ת[א-ת]{2,})'), '$1'],
  [word('אשמח ש(ת[א-ת]{2,})'), '$1'],
  [/(?<![א-ת])ש(?:כאילו|באמת|ממש) (?=[א-ת])/g, 'ש'],
  [/(?<![א-ת])([ובלמכ])איזו?שה(?:ו|י|ם|ן) (?=[א-ת])/g, '$1'],
  [word('על מנת'), 'כדי'],
  [word('(אני|אתה|אנחנו|שהוא|שאני|אז) פשוט(?= [^ו])'), '$1'],
  [word("(?:i want you to|i would like you to|i'd like you to|could you please|can you please|please)", 'gi'), ''],
  [word('in order to', 'gi'), 'to'],
  [word('due to the fact that', 'gi'), 'because'],
]
// Fillers only when they stand alone between punctuation.
const ALONE = /(^|[,.!?\n])\s*(?:בסדר|סבבה|טוב|אז|like|so|well|okay|ok|right)\s*\??\s*(?=[,.!\n]|$)/gi

const NEG = new Set(['לא', 'אל', 'בלי', 'אין', 'ללא', 'אסור', 'מבלי', 'אינו', 'אינה', 'חוץ', 'not', 'no', "don't", 'dont', 'never', 'without', "doesn't", "can't", 'except'])
const STOP = new Set(('את זה זאת זו של על עם אני אתה הוא היא אנחנו הם לי לך לו לה לנו שלי שלך שלו כל גם אז אבל או כי אם יש היה יהיה להיות רוצה צריך יכול ' +
  'הזה הזאת האלה הללו כזה כזאת מאוד יותר עכשיו פה שם שאני שאתה שהוא שזה שיש שיהיה ואני ואתה ואז וגם וזה בצורה דבר הדבר דברים משהו כמו עצמו עצמה אותו אותה איתך איתו רק עוד ' +
  'the a an is are was be to of and or it this that i you we he they my your so in on for with do does have has will would should can could just very more').split(' '))
const CUE = word('ו?ש?(?:רוצה|צריך|צריכה|חייב|חייבת|חובה|אסור|תעשה|תכין|תיצור|תבדוק|תן|תתקן|תוסיף|תסביר|בוא|אשמח|האם|איך|למה|מה|כמה|איפה|מתי|want|need|must|should|make|add|fix|create|write|check|how|what|why|when|where)', 'i')

// Fitted to Claude's own counts on 47 real prompts, within 5% in total.
export const estimateTokens = s => {
  const hebrew = s.match(/[א-ת]/g)?.length ?? 0
  const latin = s.match(/[a-z]/gi)?.length ?? 0
  return Math.ceil(hebrew * 0.7 + latin * 0.25 + (s.length - hebrew - latin) * 0.6)
}

const NOTE = '(reply in Hebrew)'

const NEGATIVE = w => NEG.has(w) || (/^[ושכ]/.test(w) && NEG.has(w.slice(1)))
const words = s => s.toLowerCase().match(new RegExp(`[${L}']+`, 'g')) ?? []

function stem(w) {
  if (!/[א-ת]/.test(w)) return w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, '') : w
  for (let i = 0; i < 2 && w.length > 3 && /^[ושהבלכמ]/.test(w); i++) w = w.slice(1)
  return w.length > 4 ? w.replace(/(?:ים|ות|[התוי])$/, '') : w
}

function features(text) {
  const all = words(text)
  return {
    stems: new Set(all.filter(w => !STOP.has(w) && !NEGATIVE(w)).map(stem)),
    negatives: all.filter(NEGATIVE).length,
    isQuestion: text.includes('?'),
    hasFact: /[0-9\uE000-\uF8FF]/.test(text),
    hasCue: CUE.test(text),
  }
}

// Spoken Hebrew repeats "now" in one sentence; the first one carries the meaning.
const dropRepeatedNow = s => s.replace(/[^.!?\n]+/g, part => {
  let seen = false
  return part.replace(word('עכשיו'), m => (seen ? '' : ((seen = true), m)))
})

function dropAdjacentRepeats(s) {
  // Hebrew doubles some words on purpose: "step step" means one at a time.
  const keep = new Set(['לאט', 'צעד', 'אחד', 'אחת', 'שלב', 'שורה', 'קצת', 'חלק', 'יום'])
  for (let n = 6; n >= 1; n--) {
    const re = new RegExp(`(?<![${L}])((?:[${L}']+[ ,]+){${n - 1}}[${L}']+)(?:[ ,]+\\1)+(?![${L}])`, 'g')
    s = s.replace(re, (m, one) => (keep.has(one) || /^\d+$/.test(one) ? m : one))
  }
  return s
}

const tidy = s => s
  .replace(/[ \t]+/g, ' ')
  .replace(/ +([,.!?:])/g, '$1')
  .replace(/,(?:\s*,)+/g, ',')
  .replace(/([.!?])\s*,/g, '$1')
  .replace(/,\s*([.!?])/g, '$1')
  .replace(/([.!?])[.!]+/g, '$1')
  .replace(/^[ ,.!?]+(?=\S)|[ ,]+$/gm, '')
  .trim()

function dropRepeatedClauses(text, strong) {
  const parts = text.split(/((?:[,.!?](?=\s|$)|\n)+\s*)/)
  const clauses = []
  for (let i = 0; i < parts.length; i += 2) {
    const end = parts[i + 1] ?? ''
    clauses.push({ text: parts[i], end, kept: true, ...features(parts[i] + end) })
  }
  const covers = (a, b) => [...b.stems].filter(s => a.stems.has(s)).length / b.stems.size
  clauses.forEach((c, i) => {
    if (c.hasFact || c.stems.size === 0) return
    const before = clauses.slice(0, i).filter(p => p.kept)
    // safe: the same words both ways. strong: most of the words were already said.
    const isRepeat = before.some(p => p.negatives === c.negatives && p.isQuestion === c.isQuestion && (strong
      ? c.stems.size > 1 && covers(p, c) >= 0.75
      : c.stems.size > 2 && p.stems.size === c.stems.size && covers(p, c) === 1))
    const others = new Set(clauses.filter(p => p !== c && p.kept).flatMap(p => [...p.stems]))
    const known = [...c.stems].filter(s => others.has(s)).length / c.stems.size
    const isEmptyTalk = strong && !c.hasCue && !c.isQuestion && c.negatives === 0 && known >= 0.65
    if (isRepeat || isEmptyTalk) c.kept = false
  })
  let out = ''
  for (const c of clauses) {
    if (c.kept) out += c.text + c.end
    else if (/[.!?\n]/.test(c.end)) {
      // The dropped clause closed a sentence: close what is left as a statement.
      out = out.replace(/[, ]+$/, '')
      out += /[.!?\n]$/.test(out) ? c.end.replace(/[.!?,]+/g, '') : c.end.replace(/[.!?,]+/g, '.')
    }
  }
  return out
}

/**
 * safe: removes only noise and exact repeats. strong: also drops clauses that add little.
 * telegraph: safe, then Hebrew becomes short English keywords. Saves about half, can lose or twist details.
 */
export function clean(input, { level = 'safe', minLength = level === 'telegraph' ? 80 : 200 } = {}) {
  const before = estimateTokens(input)
  const same = { text: input, before, after: before, saved: 0 }
  if (input.length < minLength || /[\uE000-\uF8FF]/.test(input)) return same

  const vault = []
  const hide = m => String.fromCharCode(0xe000 + vault.push(m) - 1)
  let s = input
  for (const re of PROTECT) s = s.replace(re, m => (vault.length < 6000 ? hide(m) : m))
  // In a Hebrew prompt a long line with no Hebrew is pasted output: leave it alone.
  if (/[א-ת]/.test(s)) s = s.replace(/^[^א-ת\n]{25,}$/gm, m => (vault.length < 6000 ? hide(m) : m))

  for (const [re, to] of REWRITES) s = s.replace(re, to)
  s = s.replace(word(FILLERS.join('|'), 'gi'), '')
  for (let i = 0; i < 2; i++) s = tidy(s.replace(ALONE, '$1'))
  s = dropAdjacentRepeats(tidy(dropRepeatedNow(s)))
  s = tidy(dropRepeatedClauses(s, level === 'strong'))
  if (level === 'telegraph' && /[א-ת]/.test(s)) s = `${telegraph(s).text}\n${NOTE}`

  for (let i = vault.length - 1; i >= 0; i--) s = s.replace(String.fromCharCode(0xe000 + i), () => vault[i])
  const isIntact = vault.every(v => /[\uE000-\uF8FF]/.test(v) || s.includes(v))
  const after = estimateTokens(s)
  if (!isIntact || !s || after >= before) return same
  return { text: s, before, after, saved: Math.round(100 - (100 * after) / before) }
}
