-- Security hardening. Run after 0003 (SQL Editor > New query > paste > Run).
--
-- 1. Members could rewrite their own `members` row, including `baby_id` and `role`, and so move themselves
--    into any baby whose id they knew. Users may now only change their display name, initials and color,
--    and only name, birth date and sex of the baby.
-- 2. Invite codes were 6 characters from random(), which is not cryptographically secure. They are now
--    10 characters from gen_random_bytes(): 31^10 ≈ 8 × 10^14 combinations, far too many to guess.
--    Outstanding 6-character codes are expired.
-- 3. An entry could be edited or deleted in the other parent's name. Any change to an existing entry must
--    now carry the caller as `updated_by` (and as `deleted_by` when deleting). Re-sending an unchanged row
--    (a retried upload) is still allowed. The edit history (`event_revisions`) becomes append-only.
--
-- Inserts still accept another member's id as author, because restoring a backup keeps the original authors.

-- 1. Column-level update rights -----------------------------------------------------------------

revoke update on public.members from authenticated;
grant update (display_name, initials, color_index) on public.members to authenticated;

revoke update on public.babies from authenticated;
grant update (name, birth_date, sex) on public.babies to authenticated;

-- 2. Unguessable invite codes ------------------------------------------------------------------

create extension if not exists pgcrypto with schema extensions;

create or replace function public.create_invite(p_baby_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  c text;
  b int;
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- 31 characters, no 0/O, 1/I/L
begin
  if not public.is_member(p_baby_id) then raise exception 'not a member'; end if;
  loop
    c := '';
    while length(c) < 10 loop
      b := get_byte(extensions.gen_random_bytes(1), 0);
      if b < 248 then c := c || substr(alphabet, 1 + b % 31, 1); end if;  -- 248 = 8 × 31: no modulo bias
    end loop;
    exit when not exists (select 1 from invites where code = c);
  end loop;
  insert into invites (code, baby_id, created_by) values (c, p_baby_id, auth.uid());
  return c;
end $$;

-- Same as 0001, but ignores spaces and dashes in what the partner types.
create or replace function public.join_baby(
  p_code text, p_display_name text, p_initials text, p_color_index smallint
) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into inv from invites where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) for update;
  if not found or inv.expires_at < now() or (inv.used_by is not null and inv.used_by <> auth.uid()) then
    raise exception 'invalid or expired invite code';
  end if;
  insert into members (baby_id, user_id, display_name, initials, color_index)
    values (inv.baby_id, auth.uid(), p_display_name, upper(left(p_initials, 2)), p_color_index)
    on conflict (baby_id, user_id) do nothing;
  update invites set used_by = auth.uid(), used_at = now() where code = inv.code;
  return inv.baby_id;
end $$;

update public.invites set expires_at = now() where used_by is null and length(code) < 10 and expires_at > now();

-- 3. Authorship of edits -----------------------------------------------------------------------

create or replace function public.check_event_authorship() returns trigger
language plpgsql as $$
begin
  -- auth.uid() is null for the service role and the SQL editor: no check there.
  if auth.uid() is null then return new; end if;
  if (to_jsonb(new) - 'server_updated_at') = (to_jsonb(old) - 'server_updated_at') then return new; end if;
  if new.updated_by is distinct from auth.uid() then
    raise exception 'updated_by must be the signed-in user';
  end if;
  if new.deleted_by is distinct from old.deleted_by and new.deleted_by is not null and new.deleted_by <> auth.uid() then
    raise exception 'deleted_by must be the signed-in user';
  end if;
  return new;
end $$;

create trigger events_authorship before update on public.events
  for each row execute function public.check_event_authorship();

drop policy revisions_update on public.event_revisions;
revoke update on public.event_revisions from authenticated;
