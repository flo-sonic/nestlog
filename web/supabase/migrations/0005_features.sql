-- Household management, shared settings, scheduled reminders, server backups and error reports.
-- Run after 0004 (SQL Editor > New query > paste > Run). The cron jobs that use these tables are set up
-- separately with supabase/cron.sql (see the README).

-- Settings -------------------------------------------------------------------------------------
-- babies.settings is shared by both parents: medications with their dosing interval, usual bottle amounts,
-- the feed reminder. members.prefs is per person: quick buttons and which notifications they want.

alter table public.babies add column settings jsonb not null default '{}'::jsonb;
alter table public.members add column prefs jsonb not null default '{}'::jsonb;

-- 0004 limits updates to listed columns; add the new ones.
grant update (settings) on public.babies to authenticated;
grant update (prefs) on public.members to authenticated;

-- Babies have no baby_id column, so realtime filters them by id (see Store.start).
alter publication supabase_realtime add table public.babies;

-- Invites --------------------------------------------------------------------------------------
-- Members can see and withdraw codes that haven't been used yet.

create policy invites_delete on public.invites for delete using (public.is_member(baby_id) and used_by is null);
grant delete on public.invites to authenticated;

-- Removing people, leaving, deleting an account ----------------------------------------------
-- Accounts can be deleted, so references to auth.users that aren't memberships must not block that.

alter table public.babies alter column created_by drop not null;
alter table public.babies drop constraint babies_created_by_fkey,
  add constraint babies_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null;
alter table public.invites alter column created_by drop not null;
alter table public.invites drop constraint invites_created_by_fkey,
  add constraint invites_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null;
alter table public.invites drop constraint invites_used_by_fkey,
  add constraint invites_used_by_fkey foreign key (used_by) references auth.users(id) on delete set null;

-- Takes `p_user` out of a baby. The last member leaving deletes the baby and all its entries; an owner
-- leaving hands ownership to the caregiver who joined first.
create or replace function public.drop_membership(p_baby_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare was_owner boolean;
begin
  delete from members where baby_id = p_baby_id and user_id = p_user returning role = 'owner' into was_owner;
  if not found then return; end if;
  delete from push_subscriptions where baby_id = p_baby_id and user_id = p_user;
  if not exists (select 1 from members where baby_id = p_baby_id) then
    delete from babies where id = p_baby_id;
  elsif was_owner and not exists (select 1 from members where baby_id = p_baby_id and role = 'owner') then
    update members set role = 'owner'
      where baby_id = p_baby_id and user_id = (select user_id from members where baby_id = p_baby_id order by joined_at limit 1);
  end if;
end $$;
revoke all on function public.drop_membership(uuid, uuid) from public, anon, authenticated;

-- The owner removes another caregiver (a nanny who left, an account on a lost phone).
create or replace function public.remove_member(p_baby_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where baby_id = p_baby_id and user_id = auth.uid() and role = 'owner') then
    raise exception 'only the owner can remove caregivers';
  end if;
  if p_user_id = auth.uid() then raise exception 'use leave_baby to leave'; end if;
  perform public.drop_membership(p_baby_id, p_user_id);
end $$;

create or replace function public.leave_baby(p_baby_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.drop_membership(p_baby_id, auth.uid());
end $$;

-- Leaves every baby (deleting those nobody else follows) and deletes the sign-in. Entries this person made
-- in a baby that someone else still follows stay, since they are part of that family's record.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare b uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  for b in select baby_id from public.members where user_id = auth.uid() loop
    perform public.drop_membership(b, auth.uid());
  end loop;
  delete from public.error_reports where user_id = auth.uid() and baby_id is null;
  delete from auth.users where id = auth.uid();
end $$;

-- Scheduled reminders --------------------------------------------------------------------------
-- The app computes what to remind about (it has all the rules) and keeps this table up to date; the `cron`
-- edge function sends the rows that are due to every phone that wants that kind. title/body are
-- {"en": "...", "de": "..."}.

create table public.scheduled_notifications (
  baby_id     uuid not null references public.babies(id) on delete cascade,
  key         text not null,
  kind        text not null check (kind in ('timer', 'feed', 'medication', 'checkup')),
  fire_at     timestamptz not null,
  title       jsonb not null,
  body        jsonb not null,
  sent_at     timestamptz,
  updated_at  timestamptz not null default now(),
  primary key (baby_id, key)
);
create index scheduled_notifications_due on public.scheduled_notifications (fire_at) where sent_at is null;

alter table public.scheduled_notifications enable row level security;
create policy scheduled_select on public.scheduled_notifications for select using (public.is_member(baby_id));
grant select on public.scheduled_notifications to authenticated;

-- Replaces the unsent reminders of a baby with `p_items` ([{key, kind, fire_at, title, body}]). A reminder that
-- was already sent stays sent unless its time changed (e.g. a new "next dose" after another dose).
create or replace function public.replace_notifications(p_baby_id uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_baby_id) then raise exception 'not a member'; end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'too many reminders'; end if;
  delete from scheduled_notifications
    where baby_id = p_baby_id and sent_at is null
      and key not in (select x->>'key' from jsonb_array_elements(p_items) x);
  insert into scheduled_notifications (baby_id, key, kind, fire_at, title, body)
    select p_baby_id, x.key, x.kind, x.fire_at, x.title, x.body
    from jsonb_to_recordset(p_items) as x(key text, kind text, fire_at timestamptz, title jsonb, body jsonb)
  on conflict (baby_id, key) do update set
    kind = excluded.kind, title = excluded.title, body = excluded.body, updated_at = now(),
    sent_at = case when scheduled_notifications.fire_at = excluded.fire_at then scheduled_notifications.sent_at end,
    fire_at = excluded.fire_at;
end $$;

-- Error reports --------------------------------------------------------------------------------
-- Problems from both phones (failed syncs, crashes, notifications that couldn't be set up) and from the edge
-- functions (source 'server'), shown under Settings > Problems.

create table public.error_reports (
  id          uuid primary key default gen_random_uuid(),
  baby_id     uuid references public.babies(id) on delete cascade,
  user_id     uuid default auth.uid(),
  source      text not null check (source in ('app', 'sync', 'push', 'reminders', 'server')),
  message     text not null check (char_length(message) <= 1000),
  detail      text check (char_length(detail) <= 4000),
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index error_reports_baby on public.error_reports (baby_id, created_at desc);

alter table public.error_reports enable row level security;
create policy errors_select on public.error_reports for select
  using ((baby_id is not null and public.is_member(baby_id)) or user_id = auth.uid());
create policy errors_insert on public.error_reports for insert
  with check (user_id = auth.uid() and (baby_id is null or public.is_member(baby_id)));
grant select, insert on public.error_reports to authenticated;

-- Server backups -------------------------------------------------------------------------------
-- The `cron` edge function writes a nightly JSON backup per baby to backups/<baby id>/<date>.json and keeps
-- the last 30. Members can list and download their baby's backups; only the service role writes.

insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;

create policy backups_read on storage.objects for select to authenticated
  using (bucket_id = 'backups' and public.is_member(((storage.foldername(name))[1])::uuid));

-- Function grants ------------------------------------------------------------------------------

revoke all on function public.remove_member(uuid, uuid) from public, anon;
revoke all on function public.leave_baby(uuid) from public, anon;
revoke all on function public.delete_account() from public, anon;
revoke all on function public.replace_notifications(uuid, jsonb) from public, anon;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.leave_baby(uuid) to authenticated;
grant execute on function public.delete_account() to authenticated;
grant execute on function public.replace_notifications(uuid, jsonb) to authenticated;
