# Baby Log (web)

The same app as the Swift version, built as an installable web app (PWA) on Supabase's free tier.
You don't need an Apple Developer account. Both parents add it to their iPhone home screen from Safari.

- React + TypeScript + Vite, with no UI framework
- Supabase for sign-in, the Postgres database and live updates
- Works offline: entries are saved on the phone first and uploaded when there's a connection
- English and German, chosen from the phone's language

## Setup (about 15 minutes, once)

1. **Create a Supabase project** at supabase.com (free plan). Pick a region near you, for example Frankfurt.
2. **Create the tables.** Open SQL Editor > New query, paste all of `supabase/migrations/0001_baby_log.sql`,
   and click Run. It should finish with "Success. No rows returned". Then do the same with
   `supabase/migrations/0002_grants.sql`. Without it, signing in fails with "permission denied for table members".
   For partner notifications, also run `supabase/migrations/0003_push.sql` (see below).
3. **Email sign-in.** Under Authentication > Sign In / Providers > Email, choose one:
   - Turn off **Confirm email**. This is simplest, since only the two of you will ever sign up.
   - Or leave it on, and set Authentication > URL Configuration > Site URL to your app's address
     (step 5), so the confirmation link points there.
4. **Connect the app.** Copy `.env.example` to `.env` and fill in the values from
   Project Settings > API (or Connect): the **Project URL** and the **anon / publishable** key.
   The anon key is meant to be public. Row-level security in the SQL decides who can see what.
5. **Host it** (free) on Vercel, Netlify or Cloudflare Pages: import the Git repository and set
   - root directory: `web`
   - build command: `npm run build`
   - output directory: `dist`
   - environment variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the same values as `.env`)

   Any static host with HTTPS works. HTTPS is needed for offline mode and "Add to Home Screen".
6. **On each iPhone,** open the address in Safari, tap Share > **Add to Home Screen**, and open Baby Log from
   the home screen.
   - Parent 1: create an account, then "Add our baby", then Settings > Invite partner. This gives a 6-character
     code that's valid for 7 days.
   - Parent 2: create an account, then "Join with a code".

## Partner notifications (optional, about 10 minutes)

"Anna started a feed" on the other parent's phone, via Web Push. It needs iOS 16.4 or later and the app added to the
Home Screen; each parent turns it on under Settings > Notifications.

1. Run `supabase/migrations/0003_push.sql` in the SQL Editor.
2. Create a key pair: `npx web-push generate-vapid-keys`.
3. Install the Supabase CLI, then from `web/`:
   ```
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:<your email>
   supabase functions deploy notify
   ```
4. Add `VITE_VAPID_PUBLIC_KEY=<public>` to `.env` and to your host's environment variables, then rebuild.

Without these steps the app works as before and Settings says notifications aren't set up.

## "Add to calendar" for the U check-ups (optional, 2 minutes)

iPhones only offer "Add to Calendar" for a calendar opened from a web address, so the app hands the check-up
dates to a tiny edge function that serves them back as an `.ics`. It stores nothing. From `web/`:
```
supabase functions deploy calendar --no-verify-jwt
```
Without it the link on the Check-ups screen opens an error page.

## Development

```
npm install
npm run dev          # http://localhost:5173
npm test             # domain unit tests (run in Europe/Berlin to cover DST)
npm run typecheck
npm run build
```

## How it works

| Piece | Where |
|---|---|
| Schema, row-level security, `create_baby` / `create_invite` / `join_baby` | `supabase/migrations/0001_baby_log.sql` |
| Domain rules (pure, unit-tested): duplicates, day totals, timers, WHO percentiles, backup/import | `src/domain/` |
| Sync store: IndexedDB cache, outbox, incremental pull, realtime | `src/data/store.ts` |
| Screens: Today, Timeline, entry form, entry history, Growth, Settings, sign-in, onboarding | `src/ui/` |
| Sleep prediction (wake windows by age, adjusted to the last 7 days), night/day split | `src/domain/sleep.ts` |
| Weekly comparison ("Night sleep down 40 min vs last week") | `src/domain/insights.ts` |
| U1–U9 windows and the STIKO vaccination schedule | `src/domain/checkups.ts` |
| Typed or dictated entries ("bottle 120 at 8"), parsed on the phone | `src/domain/parse.ts` |
| Paediatrician PDF (last 14 days on one page) | `src/domain/report.ts`, `src/ui/pdf.ts` |
| Partner notifications | `src/data/push.ts`, `public/push-sw.js`, `supabase/functions/notify` |
| Check-up calendar link | `src/ui/ics.ts`, `supabase/functions/calendar` |
| German strings | `src/de.ts` |

- Every change is saved on the phone first, then uploaded as an idempotent upsert. The ID is generated on the
  phone, so a retry can never create a copy.
- The other phone's changes arrive via Supabase Realtime within a second or two. As a fallback, the app also
  pulls when it comes to the foreground and every 30 seconds.
- Nothing is ever hard-deleted. A delete sets `deleted_at`, and every create, edit, delete, restore and timer stop
  writes a revision with the previous state. That's what makes "Restore this earlier version" and
  "Recently deleted" possible.
- If both of you log the same thing, a banner offers to merge the two entries. Medication given twice within
  4 hours gets a stronger warning before you save it.

## Differences from the iPhone plan

- **No home-screen widgets, Live Activity, Lock Screen timer or Siri.** Web apps can't do these on iOS. Running
  timers show at the top of the Today screen instead.
- **Your data sits on Supabase's servers** (encrypted at rest, protected by row-level security). It is not
  end-to-end encrypted the way a private iCloud share is.
- **Backups are manual.** Use Settings > Export JSON every now and then. Import is a dry run first and never
  creates duplicates.
- **Free Supabase projects pause after 7 days without any requests.** Daily use keeps it awake. If it does
  pause, click Restore in the Supabase dashboard. No data is lost.
- One baby per account (the first one you joined).
- **Typed entries instead of Apple's on-device model.** Web apps can't use the Foundation Models framework, so a small
  rule-based parser (English and German) turns "bottle 120 at 8" into an entry. It runs entirely on the phone. For voice,
  use the microphone on the iPhone keyboard. The browser's own speech recognition isn't used because on iOS it sends
  audio to Apple's servers.
- **Web Push instead of CloudKit subscriptions** for partner notifications (see above).
- **Check-up reminders** show in the app, and "Add to calendar" puts the U-windows into the phone's calendar with
  a reminder two weeks ahead. There are no push reminders for these.
