-- Bottega HQ (private shop control center), Phase 1.
-- Same walled-off pattern as the radar: schema "hq" is not exposed through the Data API, RLS is on with
-- no policies, and browsers reach it only through public.hq_* SECURITY DEFINER functions that check
-- public.is_radar_user() (the same approved-email list). The Mac sync writes through the hq-sync Edge
-- Function with a hashed ingest key. No Scopa Saga objects are touched.

create schema if not exists hq;
revoke all on schema hq from public, anon, authenticated;

-- Orders: one row per Etsy receipt (no addresses or emails are stored)
create table hq.orders (
  receipt_id        bigint primary key,
  buyer_first_name  text,
  etsy_status       text,
  is_shipped        boolean not null default false,   -- Etsy: a label was bought or the order was marked shipped
  created_at        timestamptz,
  ship_by           timestamptz,
  is_gift           boolean not null default false,
  gift_message      text,
  buyer_note        text,
  total             numeric(10,2),
  items             jsonb not null default '[]'::jsonb, -- [{listing_id,title,quantity,price,variations,personalization}]
  handled           boolean not null default false,     -- order thread has picked it up (processed_receipts.json)
  canceled          boolean not null default false,
  first_synced_at   timestamptz not null default now(),
  synced_at         timestamptz not null default now()
);
create index on hq.orders (created_at desc);

-- Print queue: one row per order line, ordered by position
create table hq.queue (
  id          bigserial primary key,
  receipt_id  bigint not null references hq.orders(receipt_id) on delete cascade,
  line_no     int not null,
  stage       text not null default 'new'
              check (stage in ('new','proof_sent','to_print','printing','printed','shipped','hold')),
  position    double precision not null default extract(epoch from now()),
  notes       text,
  updated_at  timestamptz not null default now(),
  unique (receipt_id, line_no)
);
create index on hq.queue (stage, position);

-- Printers: latest snapshot per printer + plate events
create table hq.printers (
  name        text primary key,
  status      jsonb not null,
  updated_at  timestamptz not null default now()
);
create table hq.printer_events (
  id      bigserial primary key,
  printer text not null,
  at      timestamptz not null,
  event   text not null,
  job     text,
  unique (printer, at, event, job)
);

-- Generic snapshots (sales month to date, sync heartbeat, later: finance, listings, website)
create table hq.snapshots (
  key         text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

-- Activity log (Claude threads and jobs write here; Phase 3 shows it in full)
create table hq.activity (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  source  text not null,
  text    text not null,
  link    text check (link is null or link ~ '^https://')
);

-- Ingest keys for the Mac sync (sha256 hex stored, plain key shown once)
create table hq.ingest_keys (
  id            bigserial primary key,
  name          text not null,
  key_hash      text not null unique,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked       boolean not null default false
);

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'hq' loop
    execute format('alter table hq.%I enable row level security', t);
    execute format('revoke all on hq.%I from public, anon, authenticated', t);
  end loop;
end $$;
