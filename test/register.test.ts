import { expect, test } from 'claude-code/testing'

const LONG = 'אוקיי? אני רוצה שתבדוק את הקובץ config.yaml, כאילו ממש לבדוק אותו, ואני לא רוצה שתמחק שום דבר. '.repeat(3)

for (const [name, text, origin, isCleaned] of [
  ['cleans a typed prompt', LONG, { kind: 'composer' }, true],
  ['leaves a notification alone', LONG, { kind: 'task-notification' }, false],
  ['leaves a short prompt alone', 'כאילו תבדוק', { kind: 'composer' }, false],
  ['squeezes a prompt that starts with max:', `max: ${LONG}`, { kind: 'composer' }, true],
] as const) {
  test(name, async ($, on) => {
    let reached = ''
    on('ui.toast', () => ({ value: undefined }))
    on('prompt.submit', (_, e) => {
      reached = e.text
      return { text: e.text }
    })
    await $.prompt.submit({ text, origin, wait: false } as never)
    expect(reached === text).toBe(!isCleaned)
    expect(reached.includes('כאילו')).toBe(!isCleaned)
  })
}
