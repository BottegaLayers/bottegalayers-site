-- Trend Radar, Phase 1 schema
-- Lives in its own schema "radar" inside a shared Supabase project. The schema is NOT exposed through
-- the Data API: browsers reach it only through public.radar_* functions, each of which checks
-- radar.allowed_users. Edge functions use a direct Postgres connection.

create extension if not exists pg_trgm with schema extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;

create schema if not exists radar;
revoke all on schema radar from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Access control
-- ---------------------------------------------------------------------------
create table radar.allowed_users (
  email      text primary key check (email = lower(email)),
  role       text not null default 'admin' check (role in ('admin','viewer')),
  created_at timestamptz not null default now()
);

create or replace function public.is_radar_user()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from radar.allowed_users u
    where u.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_radar_user() from public;
grant execute on function public.is_radar_user() to authenticated;


-- ---------------------------------------------------------------------------
-- Categories and feeds
-- ---------------------------------------------------------------------------
create table radar.categories (
  id         serial primary key,
  slug       text not null unique,
  name       text not null,
  color      text not null default '#82B1CF',
  sort       int  not null default 100,
  is_custom  boolean not null default true,
  created_at timestamptz not null default now()
);

create table radar.feeds (
  id                   bigserial primary key,
  title                text not null,
  url                  text not null unique check (url ~* '^https?://'),
  site_url             text,
  source_type          text not null default 'rss'
                       check (source_type in ('rss','google_news','reddit','google_trends')),
  query                text,                   -- the raw Google News query, if any
  category_id          int references radar.categories(id) on delete set null,
  enabled              boolean not null default true,
  refresh_minutes      int not null default 5 check (refresh_minutes between 5 and 1440),
  fetch_og_images      boolean not null default false,
  etag                 text,
  last_modified        text,
  last_fetch_at        timestamptz,
  last_success_at      timestamptz,
  last_status          int,
  last_error           text,
  last_new_items       int not null default 0,
  last_item_count      int not null default 0,
  consecutive_failures int not null default 0,
  next_fetch_at        timestamptz not null default now(),
  verified_at          timestamptz,
  notes                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index feeds_due_idx on radar.feeds (next_fetch_at) where enabled;

-- ---------------------------------------------------------------------------
-- Stories (groups of articles about the same thing) and articles
-- ---------------------------------------------------------------------------
create table radar.stories (
  id              bigserial primary key,
  title           text not null,
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  article_count   int not null default 1,
  publisher_count int not null default 1,     -- independent publishers (syndicated copies excluded)
  categories      int[] not null default '{}'
);
create index stories_last_seen_idx on radar.stories (last_seen_at desc);

create table radar.articles (
  id               bigserial primary key,
  guid_hash        text not null unique,         -- sha256 of feed guid (or link when no guid)
  url              text not null,                -- original link, as published in the feed
  url_norm         text not null unique,         -- normalized link used for de-duplication
  title            text not null,
  title_norm       text not null,
  summary          text,                         -- plain text only, HTML stripped server-side
  image_url        text,
  og_checked       boolean not null default false,
  publisher        text,
  publisher_domain text,
  author           text,
  published_at     timestamptz,
  discovered_at    timestamptz not null default now(),
  story_id         bigint references radar.stories(id) on delete set null,
  is_syndicated    boolean not null default false, -- same headline already seen from another publisher
  feed_ids         bigint[] not null default '{}',
  categories       int[] not null default '{}',
  keywords         text[] not null default '{}',
  fts              tsvector generated always as (
                     setweight(to_tsvector('english', coalesce(title,'')), 'A') ||
                     setweight(to_tsvector('english', coalesce(summary,'')), 'B')) stored
);
create index articles_discovered_idx on radar.articles (discovered_at desc);
create index articles_published_idx  on radar.articles (published_at desc);
create index articles_story_idx      on radar.articles (story_id);
create index articles_categories_idx on radar.articles using gin (categories);
create index articles_keywords_idx   on radar.articles using gin (keywords);
create index articles_fts_idx        on radar.articles using gin (fts);
create index articles_title_trgm_idx on radar.articles using gin (title_norm extensions.gin_trgm_ops);

-- Per-user read / saved / dismissed state
create table radar.article_state (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  article_id   bigint not null references radar.articles(id) on delete cascade,
  read_at      timestamptz,
  saved_at     timestamptz,
  dismissed_at timestamptz,
  primary key (user_id, article_id)
);
create index article_state_saved_idx on radar.article_state (user_id, saved_at) where saved_at is not null;

-- Articles queued for AI product-idea analysis (Phase 2 analyzer and the agents read this)
create table radar.idea_requests (
  id           bigserial primary key,
  article_id   bigint not null references radar.articles(id) on delete cascade,
  story_id     bigint references radar.stories(id) on delete set null,
  requested_by uuid default auth.uid(),
  requested_at timestamptz not null default now(),
  status       text not null default 'queued' check (status in ('queued','processing','done','skipped')),
  result       jsonb,
  unique (article_id)
);

-- Fetch log for feed health and the error log
create table radar.fetch_log (
  id          bigserial primary key,
  feed_id     bigint references radar.feeds(id) on delete cascade,
  started_at  timestamptz not null default now(),
  duration_ms int,
  http_status int,
  ok          boolean not null,
  new_items   int not null default 0,
  total_items int not null default 0,
  error       text,
  trigger     text not null default 'cron'
);
create index fetch_log_feed_idx on radar.fetch_log (feed_id, started_at desc);
create index fetch_log_started_idx on radar.fetch_log (started_at desc);

-- Key/value settings (signal keywords, exclusions, retention, scoring weights later)
create table radar.settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- Secrets only the server can read
create table radar.config (key text primary key, value text not null);
create table radar.api_keys (
  id           bigserial primary key,
  name         text not null,
  key_hash     text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked      boolean not null default false
);

-- ---------------------------------------------------------------------------
-- RLS on, no policies: API roles get nothing directly. Access only via security-definer functions.
-- ---------------------------------------------------------------------------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'radar' loop
    execute format('alter table radar.%I enable row level security', t);
    execute format('revoke all on radar.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function radar.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger feeds_touch before update on radar.feeds
  for each row execute function radar.touch_updated_at();

-- Server-only: check the scheduler token
create or replace function public.radar_cron_token_ok(p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from radar.config where key = 'cron_token' and value = p_token);
$$;
revoke all on function public.radar_cron_token_ok(text) from public, anon, authenticated;

-- Server-only: check an agent API key (sha256 hex of the key)
create or replace function public.radar_api_key_ok(p_hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update radar.api_keys set last_used_at = now() where key_hash = p_hash and not revoked;
  return found;
end $$;
revoke all on function public.radar_api_key_ok(text) from public, anon, authenticated;

-- Approved users: create an agent API key. The plain key is returned once and never stored.
create or replace function public.radar_create_api_key(p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if not public.is_radar_user() then raise exception 'not authorized'; end if;
  k := 'tr_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into radar.api_keys (name, key_hash)
    values (left(coalesce(nullif(trim(p_name),''),'agent'), 80), encode(extensions.digest(k, 'sha256'), 'hex'));
  return k;
end $$;
revoke all on function public.radar_create_api_key(text) from public, anon;
grant execute on function public.radar_create_api_key(text) to authenticated;

create or replace function public.radar_list_api_keys()
returns table (id bigint, name text, created_at timestamptz, last_used_at timestamptz, revoked boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_radar_user() then raise exception 'not authorized'; end if;
  return query select k.id, k.name, k.created_at, k.last_used_at, k.revoked from radar.api_keys k order by k.id;
end $$;
revoke all on function public.radar_list_api_keys() from public, anon;
grant execute on function public.radar_list_api_keys() to authenticated;

create or replace function public.radar_revoke_api_key(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_radar_user() then raise exception 'not authorized'; end if;
  update radar.api_keys set revoked = true where id = p_id;
end $$;
revoke all on function public.radar_revoke_api_key(bigint) from public, anon;
grant execute on function public.radar_revoke_api_key(bigint) to authenticated;
