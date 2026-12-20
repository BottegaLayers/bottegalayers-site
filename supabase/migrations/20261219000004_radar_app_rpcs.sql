-- Trend Radar: dashboard RPCs for reading and changing feeds, categories, settings, per-user state and
-- the idea queue. The radar schema is not exposed through the Data API, so the browser uses only these.
-- Every function checks public.is_radar_user() (approved emails in radar.allowed_users).

create or replace function radar.assert_user() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_radar_user() then raise exception 'not authorized' using errcode = '42501'; end if;
end $$;
revoke all on function radar.assert_user() from public, anon, authenticated;

-- ---------- categories
create or replace function public.radar_categories()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  return (select coalesce(jsonb_agg(to_jsonb(c) order by c.sort, c.name), '[]'::jsonb) from radar.categories c);
end $$;

create or replace function public.radar_category_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r radar.categories;
begin
  perform radar.assert_user();
  if (p ->> 'id') is null then
    insert into radar.categories (slug, name, color, sort, is_custom)
    values (left(p ->> 'slug', 60), left(p ->> 'name', 60), coalesce(p ->> 'color', '#82B1CF'),
            coalesce((p ->> 'sort')::int, 500), true)
    returning * into r;
  else
    update radar.categories set name = coalesce(left(p ->> 'name', 60), name), color = coalesce(p ->> 'color', color)
    where id = (p ->> 'id')::int returning * into r;
  end if;
  return to_jsonb(r);
end $$;

create or replace function public.radar_category_delete(p_id int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  delete from radar.categories where id = p_id;
end $$;

-- ---------- feeds
create or replace function public.radar_feeds()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  return (select coalesce(jsonb_agg((to_jsonb(f) - 'etag' - 'last_modified') order by f.category_id nulls last, f.title), '[]'::jsonb)
          from radar.feeds f);
end $$;

-- Insert or update a feed. When the URL is new or changed, the caller must have tested it
-- (the dashboard only offers Save after a successful server-side test).
create or replace function public.radar_feed_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r radar.feeds; old radar.feeds; v_url text := trim(p ->> 'url');
begin
  perform radar.assert_user();
  if v_url !~* '^https?://' then raise exception 'URL must start with http:// or https://'; end if;
  if (p ->> 'id') is null then
    insert into radar.feeds (title, url, site_url, source_type, query, category_id, refresh_minutes, fetch_og_images,
                             enabled, verified_at, next_fetch_at)
    values (left(coalesce(nullif(p ->> 'title', ''), v_url), 160), v_url, p ->> 'site_url',
            coalesce(p ->> 'source_type', 'rss'), p ->> 'query', (p ->> 'category_id')::int,
            least(greatest(coalesce((p ->> 'refresh_minutes')::int, 15), 5), 1440),
            coalesce((p ->> 'fetch_og_images')::boolean, false), true, now(), now())
    returning * into r;
  else
    select * into old from radar.feeds where id = (p ->> 'id')::bigint;
    if not found then raise exception 'feed not found'; end if;
    update radar.feeds set
      title = left(coalesce(nullif(p ->> 'title', ''), title), 160),
      url = v_url,
      source_type = coalesce(p ->> 'source_type', source_type),
      query = case when p ? 'query' then p ->> 'query' else query end,
      category_id = case when p ? 'category_id' then (p ->> 'category_id')::int else category_id end,
      refresh_minutes = least(greatest(coalesce((p ->> 'refresh_minutes')::int, refresh_minutes), 5), 1440),
      fetch_og_images = coalesce((p ->> 'fetch_og_images')::boolean, fetch_og_images),
      enabled = case when v_url <> old.url then true else enabled end,
      verified_at = case when v_url <> old.url then now() else verified_at end,
      etag = case when v_url <> old.url then null else etag end,
      last_modified = case when v_url <> old.url then null else last_modified end,
      next_fetch_at = case when v_url <> old.url then now() else next_fetch_at end
    where id = old.id returning * into r;
  end if;
  return to_jsonb(r) - 'etag' - 'last_modified';
end $$;

create or replace function public.radar_feed_set(p_id bigint, p_enabled boolean default null, p_category_id int default null,
                                                  p_clear_category boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  if p_enabled is true and exists (select 1 from radar.feeds where id = p_id and verified_at is null) then
    raise exception 'Verify this feed before enabling it';
  end if;
  update radar.feeds set
    enabled = coalesce(p_enabled, enabled),
    next_fetch_at = case when p_enabled is true then now() else next_fetch_at end,
    category_id = case when p_clear_category then null else coalesce(p_category_id, category_id) end
  where id = p_id;
end $$;

create or replace function public.radar_feed_delete(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  delete from radar.feeds where id = p_id;
end $$;

create or replace function public.radar_fetch_errors(p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  return (select coalesce(jsonb_agg(x order by x ->> 'started_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('started_at', l.started_at, 'http_status', l.http_status, 'error', l.error,
                              'trigger', l.trigger, 'feed', f.title) x
    from radar.fetch_log l left join radar.feeds f on f.id = l.feed_id
    where not l.ok order by l.started_at desc limit least(p_limit, 200)) t);
end $$;

-- ---------- settings
create or replace function public.radar_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  return (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from radar.settings);
end $$;

create or replace function public.radar_setting_set(p_key text, p_value jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  if p_key not in ('signal_keywords', 'excluded_keywords', 'retention_days', 'default_refresh_minutes', 'theme') then
    raise exception 'unknown setting %', p_key;
  end if;
  insert into radar.settings (key, value, updated_at) values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ---------- per-user article state (read / saved / dismissed)
-- p_read / p_saved / p_dismissed: true sets, false clears, null leaves unchanged.
create or replace function public.radar_set_state(p_ids bigint[], p_read boolean default null,
                                                  p_saved boolean default null, p_dismissed boolean default null)
returns int language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); n int;
begin
  perform radar.assert_user();
  insert into radar.article_state (user_id, article_id, read_at, saved_at, dismissed_at)
  select uid, a.id,
         case when p_read then now() end, case when p_saved then now() end, case when p_dismissed then now() end
  from radar.articles a where a.id = any(p_ids)
  on conflict (user_id, article_id) do update set
    read_at      = case when p_read is null then radar.article_state.read_at
                        when p_read then coalesce(radar.article_state.read_at, now()) else null end,
    saved_at     = case when p_saved is null then radar.article_state.saved_at
                        when p_saved then coalesce(radar.article_state.saved_at, now()) else null end,
    dismissed_at = case when p_dismissed is null then radar.article_state.dismissed_at
                        when p_dismissed then coalesce(radar.article_state.dismissed_at, now()) else null end;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- idea queue
create or replace function public.radar_queue_idea(p_article_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  insert into radar.idea_requests (article_id, story_id, requested_by)
  select a.id, a.story_id, auth.uid() from radar.articles a where a.id = p_article_id
  on conflict (article_id) do nothing;
end $$;

create or replace function public.radar_unqueue_idea(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  delete from radar.idea_requests where id = p_id;
end $$;

create or replace function public.radar_ideas()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform radar.assert_user();
  return (select coalesce(jsonb_agg(x order by x ->> 'requested_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', r.id, 'status', r.status, 'requested_at', r.requested_at, 'result', r.result,
      'article', jsonb_build_object('id', a.id, 'title', a.title, 'url', a.url, 'publisher', a.publisher,
                                    'publisher_domain', a.publisher_domain, 'summary', a.summary)) x
    from radar.idea_requests r left join radar.articles a on a.id = r.article_id
    order by r.requested_at desc limit 200) t);
end $$;

-- ---------- grants: approved users call these through the Data API; nobody else.
do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'radar\_%' loop
    execute format('revoke all on function %s from public, anon', f);
    if f not like 'radar_ingest_items%' and f not like 'radar_cleanup%' and f not like 'radar_cron_token_ok%'
       and f not like 'radar_api_key_ok%' and f not like 'radar_article_json%' then
      execute format('grant execute on function %s to authenticated', f);
    else
      execute format('revoke all on function %s from authenticated', f);
    end if;
  end loop;
end $$;
grant execute on function public.is_radar_user() to authenticated;

-- Approved users (edit to add people; they sign up on /radar with this exact email).
insert into radar.allowed_users (email) values ('alemannino19@gmail.com') on conflict do nothing;
