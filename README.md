<h1 align="center">Nestlog</h1>

<p align="center">
  <b>One baby log for two parents.</b><br>
  Sleep, feeds, diapers, growth and medication, logged on both phones and in sync within seconds.<br>
  An installable web app (PWA) on Supabase's free tier that works offline, in English and German.
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.gif">
    <img src="docs/media/hero-light.gif" width="880" alt="Nestlog on two phones: Anna starts a breastfeed and it appears on Jonas’s phone with a notification. Then a typed entry “dirty diaper at 9:30”, the timeline with who logged what, the sleep chart, growth on the WHO percentile curves and the Health tab with medication, check-ups and vaccinations">
  </picture>
</p>

<p align="center">
  <a href="web/README.md"><b>Set it up (about 15 minutes)</b></a>
  &nbsp;·&nbsp;
  <a href="#how-its-built">Architecture</a>
</p>

## What it does

**Logging**
- **Fifteen kinds of entry**: sleep, breastfeeding (with left and right sides), bottle, solids, pumping, diaper,
  growth, medication, temperature, symptoms, note, vaccination, check-up, milestone and tooth.
- **One-tap quick buttons** on the Today screen, chosen and ordered by each parent, with usual bottle amounts as
  buttons.
- **Timers that both phones see**: start a feed or a nap on one phone and it runs on the other. "Stopped at…" fixes
  a timer someone forgot to stop, and a forgotten timer is flagged. "Woke up briefly" pauses a sleep for a night
  waking without ending it; the wakings don't count as sleep and split the longest stretch.
- **Typed entries**: "bottle 120 at 8" or "Flasche 120 um 8" becomes an entry. A small rule-based parser runs on the
  phone, so nothing is sent anywhere. For voice, use the iPhone keyboard's microphone.
- **Who logged it**: every entry carries the parent's initials, and a full edit history with "Restore this earlier
  version" and "Recently deleted".
- **Tidy up in one go**: select entries or a whole day on the timeline and delete them together, with one undo.
- **Duplicates caught**: if both of you log the same feed, a banner offers to merge the two. Medication given twice
  within 4 hours gets a stronger warning before it's saved.

**Understanding the day**
- **Today at a glance**: time since the last feed and diaper, how long the baby has been awake or asleep, which
  breast is next, and when the next nap is likely (wake windows by age, adjusted to the last 7 days).
- **Timeline** with filters, day totals and a week-over-week comparison ("Longest night stretch up 49 min").
- **Trends**: when the baby slept on a 24-hour chart, sleep per day split into night and day, feeds, diapers and a
  fever curve with the doses given.
- **Milestones and teeth**: the common milestones with the date and age each was reached, and a tooth chart of the
  20 primary teeth.
- **Growth on the WHO curves**: weight, length and head circumference with their percentiles, for girls and boys.

**Health**
- **Medications** with their dosing interval and daily maximum: "next from 14:30", "2 of 4 in 24 h".
- **Check-ups and vaccinations**: the U1–U9 windows from the Gelbes Heft and the STIKO vaccination schedule, with
  "Add to calendar" for the check-ups.
- **Symptoms** such as cough, runny nose, vomiting or rash, with how bad they are; the last 14 days on the Health tab.
  Breathing trouble or a floppy baby gets a warning to call a doctor.
- **Foods and allergens**: every food tried, first tastes, reactions, and a checklist of the common allergens.
- **A PDF for the paediatrician**: sleep, feeds, growth, temperatures, symptoms, medication and vaccinations for 7,
  14 or 30 days or chosen dates, plus milestones and teeth.

**Between the two of you**
- **Partner notifications** ("Anna started a feed") via Web Push, iOS 16.4 and later.
- **Reminders while the app is closed**: a timer still running, a feed due, the next medication dose possible, an
  upcoming check-up or vaccination. Each parent chooses what they get and sets quiet hours.
- **Invite by code**: one parent creates the baby, the other joins with a 6-character, single-use code. Caregivers
  can be removed, and an account can be deleted with its data.
- **Backups**: one each night on the server (the last 30 are kept), plus JSON and CSV export and an import that
  never creates duplicates.
- **Problems in plain sight**: failed syncs, pushes or backups from either phone or the server show under Settings >
  Problems for 7 days, with a dot on the Settings tab.
- **Light and dark**, following the phone or set per device.

## How it's built

React + TypeScript + Vite, with no UI framework, on Supabase (Postgres, Auth, Realtime, Storage and Edge
Functions). There is no server of our own: the app is static files on any HTTPS host, and row-level security in
Postgres decides who can see what.

```mermaid
flowchart LR
  subgraph Phone["Each parent's phone (PWA)"]
    UI["Screens<br/>src/ui"] --> Domain["Domain rules<br/>src/domain (pure)"]
    UI --> Store["Sync store<br/>src/data/store.ts"]
    Store --> Cache[("IndexedDB<br/>cache + outbox")]
    SW["Service worker<br/>offline + push"]
  end
  subgraph Supabase
    DB[("Postgres<br/>row-level security")]
    RT["Realtime"]
    Fn["Edge Functions<br/>notify · cron · calendar"]
    Files[("Storage<br/>nightly backups")]
  end
  Store -- "idempotent upserts" --> DB
  DB -- "changes" --> RT -- "within seconds" --> Store
  Store -- "new entry" --> Fn -- "Web Push" --> SW
  Cron["pg_cron, every 5 min"] --> Fn --> Files
```

- **Local first.** Every change is applied on the phone at once, cached in IndexedDB and queued in an outbox, then
  uploaded as an idempotent upsert. IDs are made on the phone, so a retry can never create a copy, and the app works
  with no connection at all.
- **Sync by cursor.** The other phone's changes arrive over Supabase Realtime; as a fallback the app also pulls on
  coming to the foreground and every 30 seconds, by the server's `server_updated_at`. A pulled row never overwrites
  a local row that still has unsent changes.
- **Nothing is hard-deleted.** A delete sets `deleted_at`, and every create, edit, delete, restore and timer stop
  writes a revision with the previous state. That is what the edit history, "Recently deleted" and duplicate
  merging are built on.
- **Pure domain logic** in `src/domain/`: day totals, duplicate detection, sleep prediction, WHO percentiles, the
  U-check-up and STIKO schedules, medication intervals, the entry parser and backup import. None of it touches the
  network or the DOM, so it is unit-tested directly (run in Europe/Berlin to cover the change to and from summer time).
- **The server only sends.** The app works out which reminders are due and keeps the server's list current; a
  `cron` Edge Function, called by `pg_cron` every 5 minutes, sends what is due, writes the nightly backups and keeps
  a free project from pausing.
- **Hardened for a child's health data**: row-level security on every table, single-use invite codes, a strict
  Content-Security-Policy, optional Cloudflare Turnstile on sign-in, and push subscriptions accepted only from the
  browsers' real push services.

[`web/README.md`](web/README.md) has a table of where each piece lives.

## Run

```bash
cd web
npm install
npm run dev          # http://localhost:5173
npm test             # domain unit tests
npm run typecheck
npm run build        # static site in dist/
```

The app needs a Supabase project: copy `web/.env.example` to `web/.env` and fill in the project URL and anon key.
[`web/README.md`](web/README.md) walks through the setup (about 15 minutes, once), hosting on Vercel, Netlify or
Cloudflare Pages, adding it to the iPhone home screen, and the optional parts: partner notifications, reminders and
backups, the calendar link and bot protection.

## Why a web app

Nestlog was planned as a native iPhone app and built for the web instead, so it needs no Apple Developer account
and runs on both parents' phones from a home-screen icon. What that gives up: no widgets, Live Activities, Lock
Screen timer or Siri; data on Supabase's servers (encrypted at rest, behind row-level security) rather than
end-to-end encrypted; and one baby per account. The full list is in
[`web/README.md`](web/README.md#differences-from-the-iphone-plan).
