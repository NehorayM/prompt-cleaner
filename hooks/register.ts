import type { Register } from 'claude-code'
import { clean } from './engine.js'

// Only what a person typed. Notifications, schedules and other agents pass untouched.
const PERSON = new Set(['composer', 'bridge', 'sdk'])

export const register: Register = (on, options) => {
  const usual = options.level === 'strong' || options.level === 'telegraph' ? options.level : 'safe'

  on('prompt.submit', ($, e, next) => {
    if (e.command || e.isMeta || !PERSON.has(e.origin.kind)) return next(e)
    // "raw: ..." sends the prompt exactly as typed.
    if (/^raw:/i.test(e.text)) return next({ ...e, text: e.text.replace(/^raw:\s*/i, '') })

    // "max: ..." squeezes this one prompt as hard as the tool can.
    const isMax = /^max:/i.test(e.text)
    const typed = isMax ? e.text.replace(/^max:\s*/i, '') : e.text
    const result = clean(typed, { level: isMax ? 'telegraph' : usual })
    if (!result.saved) return next({ ...e, text: typed })
    $.ui.toast(`Prompt cleaned: about ${result.saved}% fewer tokens`)
    return next({ ...e, text: result.text })
  })
}
