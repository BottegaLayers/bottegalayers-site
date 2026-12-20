-- Bottega HQ: Etsy order sync in the cloud (runs with the Mac off) + "Sync now".
-- hq.config holds the cloud's own READ-ONLY Etsy sign-in (scopes transactions_r shops_r listings_r),
-- uploaded once from the Mac by cloud_auth.py through hq-sync. Server-only: no grants, RLS on.

create table if not exists hq.config (
  key         text primary key,
  value       text not null,
  updated_at  timestamptz not null default now()
);
alter table hq.config enable row level security;
revoke all on hq.config from public, anon, authenticated;

insert into hq.config (key, value) values
  ('cron_token', encode(extensions.gen_random_bytes(24), 'hex')),
  ('project_url', 'https://uzflapbczybqeqvawrkw.supabase.co')
on conflict (key) do nothing;

-- handled is sticky: the cloud sync doesn't know the order thread's processed list, the Mac does
create or replace function hq.keep_handled() returns trigger language plpgsql set search_path = '' as $$
begin
  new.handled := new.handled or old.handled;
  return new;
end $$;
drop trigger if exists orders_keep_handled on hq.orders;
create trigger orders_keep_handled before update on hq.orders for each row execute function hq.keep_handled();

create or replace function hq.kick_etsy() returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select value from hq.config where key = 'project_url') || '/functions/v1/hq-etsy',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-hq-cron', (select value from hq.config where key = 'cron_token')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
$$;
revoke all on function hq.kick_etsy() from public, anon, authenticated;

-- "Sync now" button: at most one kick every 30 seconds
create or replace function public.hq_sync_now() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare last timestamptz;
begin
  perform hq.assert_user();
  select updated_at into last from hq.snapshots where key = 'sync_requested';
  if last is not null and last > now() - interval '30 seconds' then
    return jsonb_build_object('ok', true, 'skipped', true);
  end if;
  insert into hq.snapshots (key, data, updated_at) values ('sync_requested', jsonb_build_object('at', now()), now())
  on conflict (key) do update set data = excluded.data, updated_at = now();
  perform hq.kick_etsy();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hq_sync_now() from public, anon;
grant execute on function public.hq_sync_now() to authenticated;

-- Server-only helpers for the hq-etsy function (direct Postgres connection, so no grants needed)
select cron.schedule('hq-etsy-every-10-min', '*/10 * * * *', $$select hq.kick_etsy()$$);
