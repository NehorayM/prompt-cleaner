// A local go-between: Claude Code talks to it, it talks to the Claude API.
// It listens on this computer only and changes only Hebrew text in user messages.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { rewrite } from './rewrite.js'

// Shortest prompt each model gets as an image. Measured on Opus 5.6 and Sonnet 5.6.
// Below 80 characters Opus saves about 65% but gets about 1 prompt in 10 wrong, so that is opt in: PROMPT_CLEANER_MIN=0.
// Haiku misreads small Hebrew text, and models that are not listed were not measured: both get plain text.
export const minLength = model => (/opus-5-6/.test(model) ? Number(process.env.PROMPT_CLEANER_MIN ?? 80) : /sonnet-5-6/.test(model) ? 200 : Infinity)

/** Which messages went out as images: digests only, never text. Kept on disk so a resumed conversation stays the same. */
export function openLedger(file = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'prompt-cleaner', 'sent')) {
  const sent = new Set()
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) if (line) sent.add(line)
  } catch {
    // The first run has no file yet.
  }
  return {
    sent,
    add(digests) {
      const fresh = digests.filter(d => !sent.has(d))
      if (!fresh.length) return
      fresh.forEach(d => sent.add(d))
      try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
        appendFileSync(file, fresh.join('\n') + '\n', { mode: 0o600 })
      } catch {
        // Without a disk the memory still holds for this session.
      }
    },
  }
}

export function startProxy(upstream = 'https://api.anthropic.com', ledger = openLedger()) {
  const target = new URL(upstream)
  const client = target.protocol === 'http:' ? http : https
  const stats = { before: 0, after: 0 }

  const server = http.createServer((request, response) => {
    const chunks = []
    request.on('data', c => chunks.push(c))
    request.on('end', () => {
      const original = Buffer.concat(chunks)
      let changed
      let result
      if (request.method === 'POST' && /\/v1\/messages(?:\/count_tokens)?(?:\?|$)/.test(request.url) && !request.headers['content-encoding']) {
        try {
          const json = JSON.parse(original)
          result = rewrite(json, { minLength: minLength(json.model), sent: ledger.sent })
          if (result.isChanged) changed = Buffer.from(JSON.stringify(json))
        } catch {
          // Anything unexpected goes through exactly as it came.
        }
      }

      let out
      const send = body => {
        const headers = { ...request.headers, host: target.host, 'content-length': body.length }
        delete headers['transfer-encoding']
        const path = target.pathname.replace(/\/$/, '') + request.url
        out = client.request({ protocol: target.protocol, hostname: target.hostname, port: target.port, method: request.method, path, headers }, answer => {
          if (body === changed) {
            // The images were refused: send what the person typed.
            if (answer.statusCode === 400) { answer.resume(); send(original); return }
            if (answer.statusCode < 300 && !request.url.includes('count_tokens')) {
              ledger.add(result.digests)
              stats.before += result.before
              stats.after += result.after
            }
          }
          response.writeHead(answer.statusCode, answer.headers)
          answer.pipe(response)
          answer.on('error', () => response.destroy())
        })
        out.on('error', () => (response.headersSent ? response.destroy() : response.writeHead(502).end()))
        out.end(body)
      }
      response.on('close', () => out.destroy())
      send(changed ?? original)
    })
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, stats, server })))
}
