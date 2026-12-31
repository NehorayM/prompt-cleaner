import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { minLength, openLedger, startProxy } from '../image/proxy.js'
import { render } from '../image/render.js'
import { rewrite } from '../image/rewrite.js'

const PROMPT = 'אני רוצה שתבדוק את השרת החדש ותכתוב לי דוח קצר על כל התקלות שמצאת בו השבוע. אל תמחק שום קובץ, ותשמור את הדוח ב /srv/reports/week.md כדי שהצוות יוכל לקרוא אותו מחר בבוקר לפני הישיבה.'
const ask = (text, model = 'claude-opus-5-6') => ({ model, messages: [{ role: 'user', content: text }] })

test('the image is a PNG billed by 28 pixel patches', () => {
  const { png, tokens } = render(PROMPT)
  assert.equal(png.toString('latin1', 1, 4), 'PNG')
  assert.equal(tokens, (png.readUInt32BE(16) / 28) * (png.readUInt32BE(20) / 28))
})
test('same text, same bytes', () => assert.ok(render(PROMPT).png.equals(render(PROMPT).png)))
test('an emoji is not dropped silently', () => assert.equal(render('שלום 🙂'), undefined))
test('a long Hebrew prompt becomes an image, paths stay as text too', () => {
  const body = ask(PROMPT)
  const { before, after } = rewrite(body)
  assert.ok(after < before * 0.5, `${before} -> ${after}`)
  assert.equal(body.messages[0].content[0].type, 'image')
  assert.match(body.messages[0].content[1].text, /\/srv\/reports\/week\.md/)
})
test('cache marks, reminders, answers, English and raw: are kept', () => {
  const kept = [`<system-reminder>${PROMPT}</system-reminder>`, `raw: ${PROMPT}`, 'Check the new server and write a short report about every failure you found in it this week. '.repeat(3), 'כן', 'OK', '1']
  for (const text of kept) { const body = ask(text); rewrite(body); assert.equal(body.messages[0].content, text) }
  const body = { messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT, cache_control: { type: 'ephemeral' } }] }] }
  rewrite(body)
  assert.deepEqual(body.messages[0].content.at(-1).cache_control, { type: 'ephemeral' })
})
test('short prompts become images when that is cheaper', () => {
  for (const text of ['תמשיך לשלב הבא בבקשה', 'איך אני בודק את זה עכשיו?', 'אני לא מבין למה זה לא עובד לי, תבדוק שוב']) {
    const body = ask(text)
    const { before, after } = rewrite(body)
    assert.deepEqual(body.messages[0].content.map(b => b.type), ['image'])
    assert.ok(after <= before / 2, `${text}: ${before} -> ${after}`)
  }
})

// Claude refuses a conversation whose earlier messages changed since it answered them.
const user = text => ({ role: 'user', content: text })
const claude = text => ({ role: 'assistant', content: [{ type: 'text', text }] })
const talk = (session, ...messages) => ({ metadata: { user_id: session }, messages: structuredClone(messages) })
const forms = body => body.messages.filter(m => m.role === 'user').map(m => (typeof m.content === 'string' ? 'text' : 'image'))
test('a message keeps the form it was first sent in', () => {
  const sent = new Set()
  const send = (body, minLength = 0) => { rewrite(body, { minLength, sent }).digests.forEach(d => sent.add(d)); return forms(body) }
  assert.deepEqual(send(talk('a', user(PROMPT))), ['image'])
  // Another model that wants text: the old message stays an image, the new one is text.
  const turns = [user(PROMPT), claude('בסדר'), user(`${PROMPT} שוב`)]
  assert.deepEqual(send(talk('a', ...turns), Infinity), ['image', 'text'])
  assert.deepEqual(send(talk('a', ...turns, claude('כן'), user('תמשיך לשלב הבא בבקשה'))), ['image', 'text', 'image'])
  // A fork has a new session.
  assert.deepEqual(send(talk('b', ...turns)), ['image', 'image'])
  // The same words in a conversation that began without the tool stay text.
  assert.deepEqual(send(talk('c', user(PROMPT), claude('שלום'), user('תודה'))), ['text', 'text'])
})
test('only new messages count in the savings', () => {
  const sent = new Set()
  const first = rewrite(talk('a', user(PROMPT)), { sent })
  first.digests.forEach(d => sent.add(d))
  assert.ok(first.before > 0)
  assert.equal(rewrite(talk('a', user(PROMPT), claude('ok'), user('OK')), { sent }).before, 0)
})
test('models that misread images get text', () => {
  assert.equal(minLength('claude-haiku-5-5'), Infinity)
  assert.equal(minLength(undefined), Infinity)
})
test('the memory survives a restart and holds no text', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'pc-')), 'x', 'sent')
  const { digests } = rewrite(ask(PROMPT))
  openLedger(file).add(digests)
  assert.ok(openLedger(file).sent.has(digests[0]))
  assert.doesNotMatch(readFileSync(file, 'utf8'), /[א-ת]/)
})
test('a refused image request is sent again as typed', async () => {
  const seen = []
  const api = http.createServer((q, r) => {
    const c = []
    q.on('data', d => c.push(d)).on('end', () => { const body = Buffer.concat(c).toString(); seen.push(body); r.writeHead(body.includes('"image"') ? 400 : 200).end('done') })
  })
  await new Promise(done => api.listen(0, '127.0.0.1', done))
  const ledger = openLedger(join(mkdtempSync(join(tmpdir(), 'pc-')), 'sent'))
  const { url, server, stats } = await startProxy(`http://127.0.0.1:${api.address().port}`, ledger)
  const answer = await fetch(`${url}/v1/messages`, { method: 'POST', body: JSON.stringify(ask(PROMPT)) })
  assert.deepEqual([answer.status, await answer.text(), seen.length, seen[1]], [200, 'done', 2, JSON.stringify(ask(PROMPT))])
  assert.deepEqual([ledger.sent.size, stats.before], [0, 0])
  server.close(); api.close(); server.closeAllConnections(); api.closeAllConnections()
})
test('the go-between passes headers, streams the answer and forwards odd bodies untouched', async () => {
  const seen = []
  const api = http.createServer((q, r) => {
    const c = []
    q.on('data', d => c.push(d)).on('end', () => { seen.push([q.headers.authorization, Buffer.concat(c).toString()]); r.writeHead(201, { 'x-a': '1' }); r.write('a'); r.end('b') })
  })
  await new Promise(done => api.listen(0, '127.0.0.1', done))
  const { url, server, stats } = await startProxy(`http://127.0.0.1:${api.address().port}`, openLedger(join(mkdtempSync(join(tmpdir(), 'pc-')), 'sent')))
  const post = body => fetch(`${url}/v1/messages?beta=true`, { method: 'POST', body, headers: { authorization: 'Bearer test' } })
  const answer = await post(JSON.stringify(ask(PROMPT)))
  assert.deepEqual([answer.status, answer.headers.get('x-a'), await answer.text()], [201, '1', 'ab'])
  assert.equal(seen[0][0], 'Bearer test')
  assert.equal(JSON.parse(seen[0][1]).messages[0].content[0].type, 'image')
  await (await post('not json')).text()
  assert.equal(seen[1][1], 'not json')
  const haiku = JSON.stringify(ask(PROMPT, 'claude-haiku-5-5'))
  await (await post(haiku)).text()
  assert.equal(JSON.parse(seen[2][1]).messages[0].content, PROMPT)
  assert.ok(stats.after < stats.before)
  assert.equal(server.address().address, '127.0.0.1')
  server.close(); api.close(); server.closeAllConnections(); api.closeAllConnections()
})
