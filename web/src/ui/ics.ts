// Calendar file for the U check-ups: one all-day entry on the day each window opens, with a reminder
// two weeks before (time to book the appointment) and one on the day.

import { t } from '../i18n'
import type { ExamStatus } from '../domain/checkups'
import type { Baby } from '../domain/types'
import { fmtDate } from './format'

const day = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
}
const escape = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n')

export function checkupCalendar(baby: Baby, exams: ExamStatus[], now = Date.now()): Blob {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lausemaus//Check-ups//EN', 'CALSCALE:GREGORIAN']
  for (const x of exams) {
    const window = t('{from} – {to}', { from: fmtDate(x.from), to: fmtDate(x.to - 86_400_000) })
    lines.push(
      'BEGIN:VEVENT',
      `UID:${baby.id}-${x.exam}@babylog`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(x.from)}`,
      `DTEND;VALUE=DATE:${day(x.from + 86_400_000)}`,
      `SUMMARY:${escape(t('{exam} for {name}', { exam: x.exam, name: baby.name }))}`,
      `DESCRIPTION:${escape(t('Recommended between {window}. Remember the Gelbes Heft and the vaccination record.', { window }))}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(t('Book the {exam} appointment', { exam: x.exam }))}`, 'TRIGGER:-P13DT15H', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(t('{exam} window opens today', { exam: x.exam }))}`, 'TRIGGER:PT9H', 'END:VALARM',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar' })
}

/**
 * https link that opens the calendar on the phone ("Add to Calendar" on iPhone), via the `calendar` edge
 * function. Null where the browser can't compress (then the file is shared/downloaded instead).
 */
export async function calendarLink(ics: Blob): Promise<string | null> {
  if (typeof CompressionStream === 'undefined') return null
  const gz = new Uint8Array(await new Response(ics.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
  let bin = ''
  for (const b of gz) bin += String.fromCharCode(b)
  const z = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/calendar?z=${z}`
}
