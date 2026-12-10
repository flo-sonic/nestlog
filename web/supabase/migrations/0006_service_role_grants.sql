-- Table privileges for the edge functions. Run after 0005 (SQL Editor > New query > paste > Run).
--
-- The `cron` and `notify` functions use the service-role key. It skips row-level security, but on newer
-- Supabase projects it still needs table privileges, or the function fails with
-- "permission denied for table ...".

grant usage on schema public to service_role;

grant select                 on public.babies                  to service_role;
grant select                 on public.members                 to service_role;
grant select                 on public.events                  to service_role;
grant select                 on public.event_revisions         to service_role;
grant select, delete         on public.push_subscriptions      to service_role;
grant select, update, delete on public.scheduled_notifications to service_role;
grant insert, delete         on public.error_reports           to service_role;
