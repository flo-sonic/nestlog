-- Schedules for the `cron` edge function. Run once after 0005, in SQL Editor > New query, after replacing
--   <project-ref>   with your project reference (Project Settings > General)
--   <cron-secret>   with the value you set as CRON_SECRET (see the README)
--
-- Every 5 minutes: send due reminders (timers left running, feeds, next medication dose, check-ups).
-- Every night at 02:30 UTC: back up every baby to Storage and clean up old reminders and error reports.
-- Both calls also count as activity, so a free project doesn't pause while nobody opens the app.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('babylog-reminders', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/cron?task=reminders',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "<cron-secret>"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$$);

select cron.schedule('babylog-backup', '30 2 * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/cron?task=backup',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "<cron-secret>"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);

-- To check: select * from cron.job_run_details order by start_time desc limit 10;
-- To stop:  select cron.unschedule('babylog-reminders'); select cron.unschedule('babylog-backup');
