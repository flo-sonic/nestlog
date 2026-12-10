-- Security fixes from the December 2026 audit. Run after 0006 (SQL Editor > New query > paste > Run).
--
-- 1. Invite codes could be used again. join_baby accepted a code a second time from the person who had already
--    used it, so a caregiver the owner removed could rejoin with their old code for the rest of its 7 days. And
--    when an account was deleted, `used_by` was set to null, which made its code look unused, so anyone who
--    still had that code could join. Now a code is deleted when it is used. When someone is removed, leaves or
--    deletes their account, all codes not used yet for that baby are deleted too, since every caregiver can see
--    them in Settings.
-- 2. A push subscription could point at any web address, and the `notify` and `cron` functions would then send
--    requests there from the server. Only the browsers' real push services are accepted now.

-- 1. Single-use invite codes -------------------------------------------------------------------

create or replace function public.join_baby(
  p_code text, p_display_name text, p_initials text, p_color_index smallint
) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into inv from invites where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) for update;
  if not found or inv.expires_at < now() or inv.used_at is not null then
    raise exception 'invalid or expired invite code';
  end if;
  insert into members (baby_id, user_id, display_name, initials, color_index)
    values (inv.baby_id, auth.uid(), p_display_name, upper(left(p_initials, 2)), p_color_index)
    on conflict (baby_id, user_id) do nothing;
  delete from invites where code = inv.code;
  return inv.baby_id;
end $$;

-- Same as 0005, plus deleting the baby's open codes.
create or replace function public.drop_membership(p_baby_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare was_owner boolean;
begin
  delete from members where baby_id = p_baby_id and user_id = p_user returning role = 'owner' into was_owner;
  if not found then return; end if;
  delete from push_subscriptions where baby_id = p_baby_id and user_id = p_user;
  delete from invites where baby_id = p_baby_id;
  if not exists (select 1 from members where baby_id = p_baby_id) then
    delete from babies where id = p_baby_id;
  elsif was_owner and not exists (select 1 from members where baby_id = p_baby_id and role = 'owner') then
    update members set role = 'owner'
      where baby_id = p_baby_id and user_id = (select user_id from members where baby_id = p_baby_id order by joined_at limit 1);
  end if;
end $$;
revoke all on function public.drop_membership(uuid, uuid) from public, anon, authenticated;

-- Codes used before this change (used_at stays set even when used_by was nulled by a deleted account).
delete from public.invites where used_at is not null;

-- 2. Push services only ------------------------------------------------------------------------
-- Chrome, Edge (Chromium), Samsung Internet, Opera and Brave use fcm.googleapis.com; Safari and iPhone home-screen
-- apps web.push.apple.com; Firefox updates.push.services.mozilla.com; old Edge *.notify.windows.com.

delete from public.push_subscriptions
  where endpoint !~ '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/';

alter table public.push_subscriptions add constraint push_subscriptions_endpoint_known check (
  endpoint ~ '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/'
  and char_length(endpoint) <= 1000
);
