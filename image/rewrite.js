// Turns the Hebrew text a person typed into image blocks, inside a Messages API request.
import { createHash } from 'node:crypto'
import { estimateTokens } from '../hooks/engine.js'
import { render } from './render.js'

const OVERHEAD = 2 // tokens an image block adds beside its patches
// Smaller savings are not worth the small risk of a misread word.
const WORTH = 0.8
// Strings where one wrong character matters are also sent as text.
const EXACT = /```[\s\S]*?```|`[^`\n]+`|https?:\/\/[^\s<>"')]+|[\w.+-]+@[\w-]+\.[\w.]+|(?:~|\.{1,2})?\/[\w.\-\/]{2,}|\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{8,}\b|\b[\w-]+\.[A-Za-z]{2,5}\b/g
// The API takes 600 images in a request. This leaves room for screenshots.
const MAX_IMAGES = 400
const cache = new Map()

/** Blocks that say the same as the text for fewer tokens, or undefined when there is nothing to gain. */
export function toImage(text) {
  if (cache.has(text)) return cache.get(text)
  let result
  const letters = text.match(/[א-ת]/g)?.length ?? 0
  // Generated text (reminders, command output) starts with a tag and is left alone.
  if (letters > text.length * 0.3 && !/^\s*</.test(text) && !/^raw:/i.test(text)) {
    const image = render(text)
    const exact = [...new Set(text.match(EXACT) ?? [])].join(' ')
    const before = estimateTokens(text)
    const after = image && image.tokens + OVERHEAD + (exact ? estimateTokens(`Exact: ${exact}`) : 0)
    if (image && after <= before * WORTH) {
      const content = [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: image.png.toString('base64') } }]
      if (exact) content.push({ type: 'text', text: `Exact: ${exact}` })
      result = { before, after, content }
    }
  }
  cache.set(text, result)
  return result
}

const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('base64url').slice(0, 16)
const asBlocks = content => (typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [])
// What stays the same about an answer every time it is sent back.
const trace = message => message && asBlocks(message.content).map(b => b.text ?? b.id ?? '').join('\n')

/**
 * Rewrites the Hebrew prompts of a request in place. Tool results are not touched.
 *
 * Claude refuses a conversation whose earlier messages changed. So a message is decided once, when it is
 * new, and `sent` (a set of digests) remembers which ones went out as images. Older messages follow it.
 * Returns the digests to remember once the request succeeds, and the tokens before and after for the new messages.
 */
export function rewrite(body, { minLength = 0, sent = new Set() } = {}) {
  const messages = body.messages ?? []
  const session = body.metadata?.user_id
  const result = { isChanged: false, before: 0, after: 0, digests: [] }
  let images = 0
  messages.forEach((message, index) => {
    if (message.role !== 'user') return
    const next = messages.slice(index + 1).find(m => m.role === 'assistant')
    const previous = trace(messages.slice(0, index).findLast(m => m.role === 'assistant'))
    let isChanged = false
    const content = asBlocks(message.content).flatMap(block => {
      if (block.type === 'image') images++
      if (block.type !== 'text' || !block.text) return [block]
      const digests = [digest(session, previous, block.text)]
      // A forked conversation has a new session, so the answer that followed identifies the message too.
      if (next) digests.push(digest(previous, block.text, trace(next)))
      const isWanted = next ? digests.some(d => sent.has(d)) : block.text.length >= minLength && images < MAX_IMAGES
      const image = isWanted && toImage(block.text)
      if (!image) return [block]
      isChanged = result.isChanged = true
      images++
      if (!next) {
        result.before += image.before
        result.after += image.after
      }
      result.digests.push(...digests)
      const { type, text, ...rest } = block // cache_control stays on the last block
      return [...image.content.slice(0, -1), { ...image.content.at(-1), ...rest }]
    })
    if (isChanged) message.content = content
  })
  return result
}
