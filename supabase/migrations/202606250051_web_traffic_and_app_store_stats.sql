-- Web traffic counters and app-store (Google Play) rating statistics.
--
-- Two independent read models:
--
-- 1. `web_traffic_daily` — one row per (site, local_date, path_bucket). The
--    counter is a per-day UPSERT, so a traffic spike never creates an
--    unbounded number of rows. The `path_bucket` keeps the public payload
--    small: only a handful of marketing paths are tracked, not every URL.
--
-- 2. `app_store_stats` — the Google Play rating summary shown on the landing
--    page and in the admin console. The app has just been published, so the
--    rating starts empty and is maintained by an admin (there is no Google
--    Play API integration in this scope). It is a single-row table with an
--    append-only version history so a change is always auditable.
--
-- Both tables are read by the backend through repositories; the browser never
-- touches them directly. `web_traffic_daily` is server-only (the public
-- counter is incremented server-side), so `authenticated` gets no grant.
--
-- The migration is IDEMPOTENT: every object is dropped before it is created.
-- A partially applied migration (a failed push) can therefore be re-run
-- safely, which is why the whole file can be replayed.

drop table if exists app_store_stat_versions;
drop table if exists app_store_stats;
drop table if exists web_traffic_daily_visitors;
drop table if exists web_traffic_daily;

create table web_traffic_daily (
  site text not null check (length(site) between 1 and 40),
  local_date date not null,
  path_bucket text not null check (length(path_bucket) between 1 and 120),
  view_count integer not null default 0 check (view_count >= 0),
  unique_visitors integer not null default 0 check (unique_visitors >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (site, local_date, path_bucket)
);

create index web_traffic_daily_date_idx
  on web_traffic_daily (site, local_date desc);

-- The per-visitor set that backs `unique_visitors`. A visitor is counted
-- once per (site, day, path): the same person opening the landing page ten
-- times in a day is one unique visitor and ten views.
--
-- `visitor_hash` is a server-side hash (sha256 + site salt) of an opaque
-- client-generated id. The raw value is never stored, so the table cannot be
-- used to recognise a person, and it is deleted with the retention worker.
create table web_traffic_daily_visitors (
  site text not null,
  local_date date not null,
  path_bucket text not null,
  visitor_hash text not null check (length(visitor_hash) between 16 and 64),
  created_at timestamptz not null default now(),
  primary key (site, local_date, path_bucket, visitor_hash)
);

create index web_traffic_daily_visitors_date_idx
  on web_traffic_daily_visitors (site, local_date desc);

create table app_store_stats (
  id uuid primary key default gen_random_uuid(),
  store text not null default 'google_play' check (store in ('google_play')),
  app_id text check (app_id is null or length(app_id) between 1 and 120),
  rating numeric(3,2) check (rating is null or (rating >= 0 and rating <= 5)),
  rating_count integer check (rating_count is null or rating_count >= 0),
  installs_band text check (
    installs_band is null
    or installs_band in ('0', '1-10', '10-50', '50-100', '100-500', '500-1000', '1000+')
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid references app_users(id) on delete restrict,
  check ((rating is null) = (rating_count is null)),
  constraint app_store_stats_rating_pair_check check (rating_count is null or rating_count >= 0),
  constraint app_store_stats_store_unique unique (store)
);

create table app_store_stat_versions (
  id uuid primary key default gen_random_uuid(),
  stat_id uuid not null references app_store_stats(id) on delete cascade,
  rating numeric(3,2),
  rating_count integer,
  installs_band text,
  reason text not null check (length(reason) between 10 and 500),
  updated_by uuid not null references app_users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index app_store_stat_versions_stat_idx
  on app_store_stat_versions (stat_id, created_at desc);

-- The history is append-only: an edited rating can never be rewritten.
create function reject_app_store_stat_version_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'app store stat versions are append-only' using errcode = '55000';
end;
$$;
create trigger app_store_stat_versions_reject_update
  before update or delete on app_store_stat_versions
  for each row execute function reject_app_store_stat_version_mutation();

alter table web_traffic_daily enable row level security;
alter table web_traffic_daily_visitors enable row level security;
alter table app_store_stats enable row level security;
alter table app_store_stat_versions enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on web_traffic_daily from anon;
    revoke all on web_traffic_daily_visitors from anon;
    revoke all on app_store_stats from anon;
    revoke all on app_store_stat_versions from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on web_traffic_daily from authenticated;
    revoke all on web_traffic_daily_visitors from authenticated;
    revoke all on app_store_stats from authenticated;
    revoke all on app_store_stat_versions from authenticated;
  end if;
end;
$$;
