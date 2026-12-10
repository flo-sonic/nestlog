// Records a server-side problem in error_reports (shown in the app under Settings > Problems).

// deno-lint-ignore no-explicit-any
export async function logError(admin: any, babyId: string | null, message: string, detail?: unknown): Promise<void> {
  console.error(message, detail)
  const text = detail instanceof Error ? `${detail.message}\n${detail.stack ?? ''}` : detail == null ? null : String(detail)
  await admin.from('error_reports').insert({
    baby_id: babyId, user_id: null, source: 'server', message: message.slice(0, 1000), detail: text?.slice(0, 4000) ?? null,
  }).then(() => {}, () => {})
}
