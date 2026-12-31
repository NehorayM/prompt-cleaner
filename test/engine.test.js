import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clean } from '../hooks/engine.js'

const PAD = ' הכלי ירוץ על שרת לינוקס וישמור לוגים. המשתמש יתחבר דרך הדפדפן ויקבל דוח יומי במייל. בסיס הנתונים יהיה פוסטגרס, והגיבוי ירוץ בלילה. צריך גם תיעוד קצר בעברית למפתחים חדשים בצוות.'
const safe = s => clean(s + PAD).text.replace(PAD.trim(), '').trim()

test('removes fillers and repeated words', () => {
  assert.equal(safe('אז אוקיי, אני כאילו ממש רוצה איזשהו כלי, כלי שעובד.'), 'אני רוצה כלי שעובד.')
})
test('keeps "I do not want you to"', () => {
  assert.match(safe('אני לא רוצה שתמחק קבצים.'), /אני לא רוצה שתמחק קבצים/)
})
test('shortens "I want you to"', () => {
  assert.equal(safe('אני רוצה שתבדוק את השרת.'), 'תבדוק את השרת.')
})
test('a tag question stays a statement', () => {
  assert.equal(safe('זה עובד טוב, אוקיי? תמשיך משם.'), 'זה עובד טוב. תמשיך משם.')
})
test('drops a sentence said twice, keeps its opposite', () => {
  const once = 'השרת החדש שולח התראות לסלאק.'
  assert.equal(safe(`${once} ${once}`), once)
  assert.match(safe(`${once} השרת החדש לא שולח התראות לסלאק.`), /לא שולח/)
})
test('keeps names that were mentioned before', () => {
  assert.match(safe('תדבר עם דוד או עם יעל על הפריסה. אני אחראי תשתית, דוד ויעל.'), /דוד ויעל\./)
})
test('never touches code, links, paths, flags or quotes', () => {
  const parts = ['`ממש ממש`', 'https://a.co/x?y=1,1', '/etc/כאילו/a.yaml'.replace('כאילו', 'nginx'), '--dry-run', '"כאילו כאילו"', '```\nls  ,  ,\n```']
  const out = clean(`תריץ כאילו ${parts.join(' וגם ')}.${PAD}`).text
  for (const part of parts) assert.ok(out.includes(part), part)
})
test('keeps "step by step" doubling', () => assert.match(safe('תסביר לי שלב שלב.'), /שלב שלב/))
test('telegraph: English keywords, protected text and negation survive', () => {
  const out = clean('אני רוצה שתבדוק את הקובץ /etc/nginx/nginx.conf ותתקן את השגיאות, אבל אל תמחק כלום. תריץ `כאילו בדיקה` בסוף.', { level: 'telegraph' }).text
  assert.match(out, /check file \/etc\/nginx\/nginx\.conf and fix errors/)
  assert.match(out, /don't delete/)
  assert.ok(out.includes('`כאילו בדיקה`'))
})
test('telegraph: past is not a request, unknown words stay in Hebrew', () => {
  const out = clean('בדקתי את השרת ומצאתי שהבלגוניה לא עובדת. תשלח לי סיכום קצר של הבעיות ותעדכן את המדריך.', { level: 'telegraph' }).text
  assert.match(out, /^I did check server/)
  assert.match(out, /בלגוניה not work/)
})
test('short prompts pass as they are', () => assert.equal(clean('כאילו תבדוק').text, 'כאילו תבדוק'))
test('same input, same output, and cleaning twice is stable', () => {
  const input = 'אוקיי? כאילו אני רוצה שתבדוק, שתבדוק את זה עכשיו, עכשיו.' + PAD
  assert.equal(clean(input).text, clean(input).text)
  assert.equal(clean(clean(input).text, { minLength: 0 }).text, clean(input).text)
})
test('English', () => {
  const pad = ' The service runs on Linux and stores logs. Users connect through a browser and receive a daily report by email. The database is Postgres and the backup runs at night. Keep it small.'
  assert.equal(clean(`Basically I want you to, um, check the the server.${pad}`).text, `check the server.${pad}`)
})
