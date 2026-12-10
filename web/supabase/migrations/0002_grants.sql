-- Table privileges for signed-in users. Run after 0001 (SQL Editor > New query > paste > Run).
--
-- Newer Supabase projects don't grant privileges on tables created in the SQL editor to the API roles,
-- which shows up as "permission denied for table ...". Row-level security (0001) still decides which
-- rows a user can see; these grants only allow the operations at all. Nothing is granted to `anon`, and
-- there is no DELETE: entries are only ever soft-deleted.

grant usage on schema public to authenticated;

grant select, update         on public.babies          to authenticated;
grant select, update         on public.members         to authenticated;
grant select                 on public.invites         to authenticated;
grant select, insert, update on public.events          to authenticated;
grant select, insert, update on public.event_revisions to authenticated;
