-- Partner notifications (Web Push). Run after 0002 (SQL Editor > New query > paste > Run).
--
-- One row per phone that turned on notifications. The `notify` Edge Function reads these with the
-- service role to tell the other parent "Anna started a feed"; users can only see and change their own.

create table public.push_subscriptions (
  endpoint    text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  baby_id     uuid not null references public.babies(id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  lang        text not null default 'en' check (lang in ('en', 'de')),
  created_at  timestamptz not null default now()
);

create index push_subscriptions_baby on public.push_subscriptions (baby_id);

alter table public.push_subscriptions enable row level security;

create policy push_select on public.push_subscriptions for select using (user_id = auth.uid());
create policy push_insert on public.push_subscriptions for insert
  with check (user_id = auth.uid() and public.is_member(baby_id));
create policy push_update on public.push_subscriptions for update
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(baby_id));
create policy push_delete on public.push_subscriptions for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.push_subscriptions to authenticated;
