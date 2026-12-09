-- Baby Log schema. Run once in Supabase: SQL Editor > New query > paste > Run.
--
-- Access model: a user can read and write a baby's data only if they are in `members` for that baby.
-- Members are added only through the security-definer functions create_baby() and join_baby(),
-- so nobody can add themselves to someone else's baby without a valid invite code.
-- Events and revisions are never hard-deleted (no DELETE policy): deletes are soft (deleted_at).

-- Tables ---------------------------------------------------------------------------------------

create table public.babies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  birth_date  date not null,
  sex         text not null check (sex in ('female', 'male')),
  created_at  timestamptz not null default now(),
  created_by  uuid not null references auth.users(id)
);

create table public.members (
  baby_id       uuid not null references public.babies(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  display_name  text not null,
  initials      text not null check (char_length(initials) between 1 and 2),
  color_index   smallint not null default 0,
  role          text not null default 'parent' check (role in ('owner', 'parent')),
  joined_at     timestamptz not null default now(),
  primary key (baby_id, user_id)
);

create table public.invites (
  code        text primary key,
  baby_id     uuid not null references public.babies(id) on delete cascade,
  created_by  uuid not null references auth.users(id),
  expires_at  timestamptz not null default now() + interval '7 days',
  used_by     uuid references auth.users(id),
  used_at     timestamptz
);

create table public.events (
  id                 uuid primary key,
  baby_id            uuid not null references public.babies(id) on delete cascade,
  type               text not null,
  started_at         timestamptz not null,
  ended_at           timestamptz,
  is_running         boolean not null default false,
  time_zone_id       text,
  amount_ml          double precision not null default 0,
  payload            jsonb not null default '{}'::jsonb,
  payload_version    smallint not null default 1,
  note               text,
  created_at         timestamptz not null,
  created_by         uuid not null,
  updated_at         timestamptz not null,
  updated_by         uuid not null,
  deleted_at         timestamptz,
  deleted_by         uuid,
  -- Set by the server on every write; clients pull changes by this cursor.
  server_updated_at  timestamptz not null default clock_timestamp()
);

create index events_baby_started on public.events (baby_id, started_at desc);
create index events_baby_server_updated on public.events (baby_id, server_updated_at);
create index events_running on public.events (baby_id) where is_running and deleted_at is null;

create table public.event_revisions (
  id                 uuid primary key,
  event_id           uuid not null references public.events(id) on delete cascade,
  baby_id            uuid not null references public.babies(id) on delete cascade,
  action             text not null check (action in ('created', 'edited', 'deleted', 'restored', 'timerStopped')),
  at                 timestamptz not null,
  by                 uuid not null,
  reason             text,
  snapshot           jsonb,
  server_updated_at  timestamptz not null default clock_timestamp()
);

create index revisions_event on public.event_revisions (event_id);
create index revisions_baby_server_updated on public.event_revisions (baby_id, server_updated_at);

-- server_updated_at is always the server's clock, never the client's.
create or replace function public.touch_server_updated_at() returns trigger
language plpgsql as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

create trigger events_touch before insert or update on public.events
  for each row execute function public.touch_server_updated_at();
create trigger revisions_touch before insert or update on public.event_revisions
  for each row execute function public.touch_server_updated_at();

-- Membership helper ----------------------------------------------------------------------------

create or replace function public.is_member(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where baby_id = b and user_id = auth.uid());
$$;

-- Row level security ---------------------------------------------------------------------------

alter table public.babies enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.events enable row level security;
alter table public.event_revisions enable row level security;

create policy babies_select on public.babies for select using (public.is_member(id));
create policy babies_update on public.babies for update using (public.is_member(id)) with check (public.is_member(id));

create policy members_select on public.members for select using (public.is_member(baby_id));
create policy members_update_self on public.members for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy invites_select on public.invites for select using (public.is_member(baby_id));

create policy events_select on public.events for select using (public.is_member(baby_id));
create policy events_insert on public.events for insert with check (public.is_member(baby_id));
create policy events_update on public.events for update
  using (public.is_member(baby_id)) with check (public.is_member(baby_id));

create policy revisions_select on public.event_revisions for select using (public.is_member(baby_id));
create policy revisions_insert on public.event_revisions for insert with check (public.is_member(baby_id));
create policy revisions_update on public.event_revisions for update
  using (public.is_member(baby_id)) with check (public.is_member(baby_id));

-- Functions called by the app ------------------------------------------------------------------

-- Owner onboarding: creates the baby and the caller's membership in one step.
create or replace function public.create_baby(
  p_name text, p_birth_date date, p_sex text,
  p_display_name text, p_initials text, p_color_index smallint
) returns uuid
language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into babies (name, birth_date, sex, created_by)
    values (p_name, p_birth_date, p_sex, auth.uid()) returning id into b;
  insert into members (baby_id, user_id, display_name, initials, color_index, role)
    values (b, auth.uid(), p_display_name, upper(left(p_initials, 2)), p_color_index, 'owner');
  return b;
end $$;

-- Creates a 6-character invite code for the partner, valid for 7 days.
create or replace function public.create_invite(p_baby_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  c text;
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- no 0/O, 1/I/L
begin
  if not public.is_member(p_baby_id) then raise exception 'not a member'; end if;
  loop
    select string_agg(substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1), '')
      into c from generate_series(1, 6);
    exit when not exists (select 1 from invites where code = c);
  end loop;
  insert into invites (code, baby_id, created_by) values (c, p_baby_id, auth.uid());
  return c;
end $$;

-- Partner onboarding: redeems an invite code and adds the caller as a member.
create or replace function public.join_baby(
  p_code text, p_display_name text, p_initials text, p_color_index smallint
) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into inv from invites where code = upper(trim(p_code)) for update;
  if not found or inv.expires_at < now() or (inv.used_by is not null and inv.used_by <> auth.uid()) then
    raise exception 'invalid or expired invite code';
  end if;
  insert into members (baby_id, user_id, display_name, initials, color_index)
    values (inv.baby_id, auth.uid(), p_display_name, upper(left(p_initials, 2)), p_color_index)
    on conflict (baby_id, user_id) do nothing;
  update invites set used_by = auth.uid(), used_at = now() where code = inv.code;
  return inv.baby_id;
end $$;

revoke all on function public.create_baby(text, date, text, text, text, smallint) from public, anon;
revoke all on function public.create_invite(uuid) from public, anon;
revoke all on function public.join_baby(text, text, text, smallint) from public, anon;
grant execute on function public.create_baby(text, date, text, text, text, smallint) to authenticated;
grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.join_baby(text, text, text, smallint) to authenticated;

-- Live updates: the partner's phone hears about new rows within a second or two.
alter publication supabase_realtime add table public.events, public.event_revisions, public.members;
