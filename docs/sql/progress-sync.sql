-- REVIEW ARTIFACT. Do not apply to production without the project owner's explicit approval.
-- Run once, as the database owner, before deploying the client that uses it.
-- One private row per account: completed sessions and saved study plans, only after
-- that person turns on sync. Adds one table; changes nothing that already exists.
-- Undo (deletes every synced copy): drop table public.studyroom_progress;
--                                   drop function public.studyroom_progress_stamp();
begin;
create table public.studyroom_progress (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  -- Identifies this copy, so a deleted and re-created one is never mistaken for the original.
  copy_id uuid not null default gen_random_uuid(),
  revision bigint not null default 1,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 786432),
  updated_at timestamptz not null default now()
);
alter table public.studyroom_progress enable row level security;
revoke all on public.studyroom_progress from public, anon, authenticated;
grant select, delete, insert (user_id, data), update (data) on public.studyroom_progress to authenticated;
create policy own_progress_read on public.studyroom_progress for select to authenticated using (user_id = (select auth.uid()));
create policy own_progress_insert on public.studyroom_progress for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_progress_update on public.studyroom_progress for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_progress_delete on public.studyroom_progress for delete to authenticated using (user_id = (select auth.uid()));
-- The database numbers revisions. Clients update "where revision = the one I read",
-- so a device holding an old copy changes zero rows instead of overwriting newer work.
create function public.studyroom_progress_stamp() returns trigger language plpgsql
set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;
revoke all on function public.studyroom_progress_stamp() from public, anon, authenticated;
create trigger studyroom_progress_stamp before update on public.studyroom_progress for each row execute function public.studyroom_progress_stamp();
commit;
