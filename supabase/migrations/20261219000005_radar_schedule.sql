-- Trend Radar scheduler: pg_cron calls the radar-ingest edge function every 5 minutes,
-- and runs data-retention cleanup daily at 08:15 UTC (3:15 AM ET).
-- Requires radar.config rows 'project_url' and 'cron_token'. This migration creates a random
-- token; set project_url once per project:
--   insert into radar.config values ('project_url', 'https://<project-ref>.supabase.co')
--   on conflict (key) do update set value = excluded.value;

insert into radar.config (key, value)
  values ('cron_token', encode(extensions.gen_random_bytes(24), 'hex'))
  on conflict (key) do nothing;

create or replace function radar.kick_ingest() returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select value from radar.config where key = 'project_url') || '/functions/v1/radar-ingest',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-radar-cron', (select value from radar.config where key = 'cron_token')),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000);
$$;
revoke all on function radar.kick_ingest() from public, anon, authenticated;

select cron.schedule('radar-ingest-every-5-min', '*/5 * * * *', $$select radar.kick_ingest()$$);
select cron.schedule('radar-cleanup-daily', '15 8 * * *', $$select public.radar_cleanup()$$);
