// Serves a calendar file built by the app (src/ui/ics.ts) from a real https URL.
//
// iPhones only offer "Add to Calendar" for an .ics opened from a web address; a file generated in the
// browser can only be downloaded or shared. The app gzips the calendar into the `z` query parameter
// (base64url) and opens /functions/v1/calendar?z=…; this function just unpacks it and returns it as
// text/calendar. It stores nothing and only ever answers with a calendar.
//
// Deploy (no login is needed to open the link): supabase functions deploy calendar --no-verify-jwt

const MAX = 64 * 1024

async function gunzip(b64: string): Promise<string> {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX) throw new Error('too large')
    chunks.push(value)
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer())
}

Deno.serve(async (req) => {
  const z = new URL(req.url).searchParams.get('z')
  if (!z || z.length > MAX) return new Response('Missing calendar', { status: 400 })
  let ics: string
  try {
    ics = await gunzip(z)
  } catch {
    return new Response('Invalid calendar', { status: 400 })
  }
  if (!ics.startsWith('BEGIN:VCALENDAR') || !ics.trimEnd().endsWith('END:VCALENDAR')) {
    return new Response('Invalid calendar', { status: 400 })
  }
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="check-ups.ics"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
})
