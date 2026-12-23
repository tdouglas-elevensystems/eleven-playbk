-- Playbk shared database. Paste this whole file into Supabase: SQL Editor -> New query -> Run.
-- Safe to run more than once.

-- 1. Who may use Playbk. Add or remove people here.
create table if not exists public.playbk_members (email text primary key);
alter table public.playbk_members enable row level security;   -- no policies: not readable from the app
insert into public.playbk_members (email) values
  ('tdouglas@elevensystems.com'),
  ('alowery@elevensystems.com'),
  ('bshady@elevensystems.com'),
  ('npennington@elevensystems.com')
on conflict do nothing;

create or replace function public.is_playbk_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.playbk_members m
    where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_playbk_member() from public, anon;
grant execute on function public.is_playbk_member() to authenticated;

-- 2. One row per deal.
create table if not exists public.opps (
  id          text primary key,
  data        jsonb not null,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  updated_by  text
);
alter table public.opps enable row level security;

drop policy if exists opps_select on public.opps;
drop policy if exists opps_insert on public.opps;
drop policy if exists opps_update on public.opps;
drop policy if exists opps_delete on public.opps;
create policy opps_select on public.opps for select to authenticated using ((select public.is_playbk_member()));
create policy opps_insert on public.opps for insert to authenticated with check ((select public.is_playbk_member()));
create policy opps_update on public.opps for update to authenticated
  using ((select public.is_playbk_member())) with check ((select public.is_playbk_member()));
create policy opps_delete on public.opps for delete to authenticated using ((select public.is_playbk_member()));

revoke all on public.opps from anon, public;
grant select, insert, update, delete on public.opps to authenticated;

-- The server stamps who changed a deal and when, and bumps the version
-- (used to stop two people silently overwriting each other).
create or replace function public.opps_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', new.updated_by);
  if tg_op = 'UPDATE' then new.version := old.version + 1; else new.version := 1; end if;
  return new;
end $$;
drop trigger if exists opps_stamp on public.opps;
create trigger opps_stamp before insert or update on public.opps
  for each row execute function public.opps_stamp();

-- 3. History: every overwritten or deleted version of a deal is kept here.
-- Not visible in the app; recover from the Supabase dashboard if needed.
create table if not exists public.opps_history (
  history_id  bigint generated always as identity primary key,
  opp_id      text not null,
  data        jsonb not null,
  version     integer,
  changed_by  text,
  changed_at  timestamptz not null default now(),
  op          text not null
);
alter table public.opps_history enable row level security;   -- no policies: dashboard only
revoke all on public.opps_history from anon, authenticated, public;

create or replace function public.opps_keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.opps_history (opp_id, data, version, changed_by, op)
  values (old.id, old.data, old.version, auth.jwt() ->> 'email', tg_op);
  return null;
end $$;
drop trigger if exists opps_history on public.opps;
create trigger opps_history after update or delete on public.opps
  for each row execute function public.opps_keep_history();

-- 5. Weekly pipeline snapshots for the Dashboard (trend and week-over-week changes).
-- One row per week (the Monday's date). Playbk keeps the current week's row up to date.
create table if not exists public.pipeline_snapshots (
  week        date primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);
alter table public.pipeline_snapshots enable row level security;
drop policy if exists snaps_select on public.pipeline_snapshots;
drop policy if exists snaps_insert on public.pipeline_snapshots;
drop policy if exists snaps_update on public.pipeline_snapshots;
create policy snaps_select on public.pipeline_snapshots for select to authenticated using ((select public.is_playbk_member()));
create policy snaps_insert on public.pipeline_snapshots for insert to authenticated with check ((select public.is_playbk_member()));
create policy snaps_update on public.pipeline_snapshots for update to authenticated
  using ((select public.is_playbk_member())) with check ((select public.is_playbk_member()));
revoke all on public.pipeline_snapshots from anon, public;
grant select, insert, update on public.pipeline_snapshots to authenticated;

create or replace function public.snaps_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', new.updated_by);
  return new;
end $$;
drop trigger if exists snaps_stamp on public.pipeline_snapshots;
create trigger snaps_stamp before insert or update on public.pipeline_snapshots
  for each row execute function public.snaps_stamp();

-- 6. Check: every table should say rls_on = true.
select relname as table_name, relrowsecurity as rls_on
from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
order by relname;

-- 6. Buyer Plan links (/api/plan) read deals with the server-side secret key (service_role).
--    Read-only: the route only ever looks up one deal by its share token.
grant select on public.opps to service_role;

-- 7. Deal Inspector: one reading per open deal per day, written overnight by /api/inspect.
--    Only the people listed in can_see_inspector() can read it. Add an email there to share it.
create table if not exists public.inspector_readings (
  day      date not null,
  opp_id   text not null,
  data     jsonb not null,
  primary key (day, opp_id)
);
alter table public.inspector_readings enable row level security;
create or replace function public.can_see_inspector() returns boolean
language sql stable set search_path = '' as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in ('tdouglas@elevensystems.com');
$$;
revoke all on function public.can_see_inspector() from public, anon;
grant execute on function public.can_see_inspector() to authenticated;
drop policy if exists inspector_select on public.inspector_readings;
create policy inspector_select on public.inspector_readings for select to authenticated using ((select public.can_see_inspector()));
revoke all on public.inspector_readings from anon, authenticated, public;
grant select on public.inspector_readings to authenticated;
grant select, insert, update on public.inspector_readings to service_role;
