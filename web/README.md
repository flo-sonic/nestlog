# Lausemaus (web)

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
   Then run `0003_push.sql`, `0004_hardening.sql`, `0005_features.sql` and `0006_service_role_grants.sql` the same way, in that order. 0005 adds
   shared settings, removing caregivers, account deletion, reminders, error reports and the `backups` storage bucket.
3. **Email sign-in.** Under Authentication > Sign In / Providers > Email, choose one:
   - Turn off **Confirm email**. This is simplest, since only the two of you will ever sign up.
   - Or leave it on, and set Authentication > URL Configuration > Site URL to your app's address
     (step 5), so the confirmation link points there.

   Either way, add your app's address to Authentication > URL Configuration > **Redirect URLs**, so the link in the
   "Forgot password?" email opens the app, where you then choose a new password.
4. **Connect the app.** Copy `.env.example` to `.env` and fill in the values from
   Project Settings > API (or Connect): the **Project URL** and the **anon / publishable** key.
   The anon key is meant to be public. Row-level security in the SQL decides who can see what.
5. **Host it** (free) on Vercel, Netlify or Cloudflare Pages: import the Git repository and set
   - root directory: `web`
   - build command: `npm run build`
   - output directory: `dist`
   - environment variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the same values as `.env`)

   Any static host with HTTPS works. HTTPS is needed for offline mode and "Add to Home Screen".
6. **On each iPhone,** open the address in Safari, tap Share > **Add to Home Screen**, and open Lausemaus from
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

## Reminders while the app is closed, and nightly backups (optional, about 10 minutes)

Needs partner notifications (above) set up first. A small `cron` edge function, called every 5 minutes by the
database's scheduler, sends:

- **Timer still running**: a feed or pump over an hour, a sleep over 14 hours
- **Feed due**: when a set number of hours has passed since the last feed (Settings > Notifications; off by default)
- **Next medication dose possible**: for medications with "Notify when the next dose is possible" (Health tab)
- **Check-ups and vaccinations**: two weeks before a U window opens, on the day it opens, and on vaccination due dates

Each person chooses what they want and can set quiet hours (Settings > Notifications). The app works out what to remind
about and keeps the server's list current; the function only sends what is due. Every night it also writes a backup
of each baby to Storage (the last 30 are kept; restore under Settings > Backup) and tidies up. These calls also keep a
free project from pausing while nobody opens the app.

1. Pick a long random secret, e.g. `openssl rand -hex 32`.
2. From `web/`:
   ```
   supabase secrets set CRON_SECRET=<secret>
   supabase functions deploy cron --no-verify-jwt
   supabase functions deploy notify
   ```
3. Open `supabase/cron.sql`, replace `<project-ref>` and `<cron-secret>`, and run it in the SQL Editor.
   It turns on the `pg_cron` and `pg_net` extensions and schedules both jobs.

Problems the function runs into (a failed push, a failed backup) appear in the app under Settings > Problems, next to
problems from both phones.

## "Add to calendar" for the U check-ups (optional, 2 minutes)

iPhones only offer "Add to Calendar" for a calendar opened from a web address, so the app hands the check-up
dates to a tiny edge function that serves them back as an `.ics`. It stores nothing. From `web/`:
```
supabase functions deploy calendar --no-verify-jwt
```
Without it the link on the Check-ups screen opens an error page.

## Security

**Database fixes.** Run `supabase/migrations/0007_security_fixes.sql` in the SQL Editor after the other migrations
(on a new project too). It makes invite codes single-use, deletes a baby's open codes when someone is removed or
leaves, and only accepts push subscriptions from the browsers' real push services. If you set up reminders and
backups, also redeploy the cron function, which now deletes the backups of babies that no longer exist:
`supabase functions deploy cron --no-verify-jwt`.

**Bot protection (recommended, about 5 minutes).** A Cloudflare Turnstile check on sign-in, sign-up and "Forgot
password?" stops scripts from mass-creating accounts or trying passwords. It is free, sets no cookies, and usually
passes without anyone having to click anything.

1. In the Cloudflare dashboard, open Turnstile > Add widget. Add your app's domain (and `localhost` if you want it
   in development), choose **Managed**, and create it.
2. Add `VITE_TURNSTILE_SITE_KEY=<site key>` to `.env` and to your host's environment variables, and deploy.
3. **Only after that deploy is live:** in Supabase, open Authentication > Attack Protection, turn on
   **Enable Captcha protection**, choose Turnstile, and paste the **secret key**. Turning it on before the new
   app is live locks everyone out of signing in.

**Passwords.** In Authentication > Providers > Email (or Sign In / Providers > Email):

- **Minimum password length: 12** (the app asks for the same, `PASSWORD_MIN` in `src/ui/Auth.tsx`). Existing
  shorter passwords still sign in; only new ones must be longer.
- **Secure password change: on**, but only once this version of the app is live. Someone who signed in more than a
  day ago then gets a code by email before Settings > Change password works, so a phone left unlocked can't be used
  to take over the account. Older versions of the app have no field for that code.
- **Prevent use of leaked passwords: on**, if your plan has it (Pro and up).

Changing the password, in Settings or through "Forgot password?", signs out every other device.

`vercel.json` already allows Turnstile's script and frame (`challenges.cloudflare.com`) in the Content-Security-Policy;
on another host, add the same. Without a site key the app shows no check, which only works while captcha protection
is off in Supabase.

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
| Paediatrician PDF (7, 14, 30 days or chosen dates; temperatures, symptoms, medication, vaccinations, milestones) | `src/domain/report.ts`, `src/ui/pdf.ts` |
| Trends: sleep per day on a 24-hour chart, feeds, diapers, fever curve | `src/domain/charts.ts`, `src/ui/Trends.tsx`, `src/ui/charts.tsx` |
| Night wakings: pausing a running sleep, time asleep without the wakings | `src/domain/mutations.ts` (`pauseSleep`), `src/domain/payloads.ts` (`sleepIntervals`) |
| Milestones and the tooth chart | `src/domain/development.ts`, `src/ui/Development.tsx` |
| Medications with dosing interval and daily maximum, "next dose from …" | `src/domain/medication.ts`, `src/ui/Medications.tsx` |
| Foods tried and the allergen checklist (from the solids entries) | `src/domain/foods.ts`, `src/ui/Foods.tsx` |
| Shared settings and personal preferences (quick buttons, usual amounts, notifications) | `src/domain/settings.ts` |
| Reminders while the app is closed, nightly backups | `src/domain/schedule.ts`, `src/data/reminders.ts`, `supabase/functions/cron`, `supabase/cron.sql` |
| Error reporting (Settings > Problems) | `src/data/errors.ts`, `supabase/functions/_shared/errors.ts` |
| Removing caregivers, leaving, deleting the account | `supabase/migrations/0005_features.sql`, `src/ui/SettingsSections.tsx` |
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
- **Backups**: with the scheduled jobs set up, the server keeps a backup of each of the last 30 nights. You can also
  export one any time (Settings > Export JSON). Import is a dry run first and never creates duplicates.
- **Free Supabase projects pause after 7 days without any requests.** Daily use or the scheduled jobs (above) keep it awake. If it does
  pause, click Restore in the Supabase dashboard. No data is lost.
- One baby per account (the first one you joined).
- **Typed entries instead of Apple's on-device model.** Web apps can't use the Foundation Models framework, so a small
  rule-based parser (English and German) turns "bottle 120 at 8" into an entry. It runs entirely on the phone. For voice,
  use the microphone on the iPhone keyboard. The browser's own speech recognition isn't used because on iOS it sends
  audio to Apple's servers.
- **Web Push instead of CloudKit subscriptions** for partner notifications (see above).
- **Check-up reminders** show in the app, arrive as notifications once the scheduled jobs are set up, and "Add to
  calendar" puts the U-windows into the phone's calendar with a reminder two weeks ahead.
