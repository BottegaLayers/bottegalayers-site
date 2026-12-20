-- Trend Radar, Phase 1: ingestion, de-duplication, story grouping and dashboard RPCs

-- ---------------------------------------------------------------------------
-- Ingestion (service role only). Items are already parsed, sanitized and
-- normalized by the radar-ingest edge function.
-- De-duplication order: guid hash -> normalized URL -> same publisher + ~same headline.
-- Story grouping: headline trigram similarity >= 0.55 within 4 days.
-- Syndication: identical headline from a different publisher (does not count as
-- independent coverage).
-- ---------------------------------------------------------------------------
create or replace function public.radar_ingest_items(p_feed_id bigint, p_items jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  it jsonb; v_cat int; v_existing bigint; v_story bigint; v_same boolean; v_synd boolean;
  v_new int := 0; v_aid bigint; v_title text; v_domain text; v_pub timestamptz; v_newpub boolean;
begin
  select category_id into v_cat from radar.feeds where id = p_feed_id;
  perform set_config('pg_trgm.similarity_threshold', '0.5', true);

  for it in select * from jsonb_array_elements(p_items) loop
    v_title  := it ->> 'title_norm';
    v_domain := nullif(it ->> 'publisher_domain', '');
    v_pub    := nullif(it ->> 'published_at', '')::timestamptz;
    if v_title is null or v_title = '' then continue; end if;

    v_existing := null;
    select id into v_existing from radar.articles
      where guid_hash = it ->> 'guid_hash' or url_norm = it ->> 'url_norm' limit 1;
    if v_existing is null then
      select a.id into v_existing from radar.articles a
        where a.discovered_at > now() - interval '4 days'
          and a.publisher_domain is not distinct from v_domain
          and a.title_norm operator(extensions.%) v_title
          and extensions.similarity(a.title_norm, v_title) >= 0.9
        limit 1;
    end if;

    if v_existing is not null then
      update radar.articles set
        feed_ids   = case when p_feed_id = any(feed_ids) then feed_ids else feed_ids || p_feed_id end,
        categories = case when v_cat is null or v_cat = any(categories) then categories else categories || v_cat end,
        image_url  = coalesce(image_url, nullif(it ->> 'image_url', '')),
        keywords   = (select coalesce(array_agg(distinct k), '{}') from unnest(keywords || coalesce(
                       (select array_agg(x) from jsonb_array_elements_text(it -> 'keywords') x), '{}')) k)
      where id = v_existing;
      continue;
    end if;

    -- find a story to join
    v_story := null; v_same := false;
    select a.story_id, a.title_norm = v_title into v_story, v_same
      from radar.articles a
      where a.discovered_at > now() - interval '4 days'
        and a.story_id is not null
        and a.title_norm operator(extensions.%) v_title
        and extensions.similarity(a.title_norm, v_title) >= 0.55
      order by extensions.similarity(a.title_norm, v_title) desc
      limit 1;

    if v_story is null then
      insert into radar.stories (title, categories)
        values (it ->> 'title', case when v_cat is null then '{}'::int[] else array[v_cat] end)
        returning id into v_story;
      v_synd := false;
    else
      v_synd := coalesce(v_same, false);
      v_newpub := not v_synd and not exists (
        select 1 from radar.articles where story_id = v_story and publisher_domain is not distinct from v_domain);
      update radar.stories set
        last_seen_at    = now(),
        article_count   = article_count + 1,
        publisher_count = publisher_count + case when v_newpub then 1 else 0 end,
        categories      = case when v_cat is null or v_cat = any(categories) then categories else categories || v_cat end
      where id = v_story;
    end if;

    v_aid := null;
    insert into radar.articles (guid_hash, url, url_norm, title, title_norm, summary, image_url,
                                 publisher, publisher_domain, author, published_at, story_id,
                                 is_syndicated, feed_ids, categories, keywords)
    values (it ->> 'guid_hash', it ->> 'url', it ->> 'url_norm', left(it ->> 'title', 400), v_title,
            left(nullif(it ->> 'summary', ''), 1200), nullif(it ->> 'image_url', ''),
            nullif(it ->> 'publisher', ''), v_domain, nullif(left(it ->> 'author', 120), ''),
            least(v_pub, now()), v_story, v_synd, array[p_feed_id],
            case when v_cat is null then '{}'::int[] else array[v_cat] end,
            coalesce((select array_agg(x) from jsonb_array_elements_text(it -> 'keywords') x), '{}'))
    on conflict do nothing
    returning id into v_aid;
    if v_aid is not null then v_new := v_new + 1; end if;
  end loop;
  return v_new;
end $$;
revoke all on function public.radar_ingest_items(bigint, jsonb) from public, anon, authenticated;

-- Data retention (runs daily). Saved and queued articles are kept.
create or replace function public.radar_cleanup()
returns void language plpgsql security definer set search_path = '' as $$
declare days int;
begin
  select coalesce((value #>> '{}')::int, 90) into days from radar.settings where key = 'retention_days';
  days := coalesce(days, 90);
  delete from radar.articles a
    where a.discovered_at < now() - make_interval(days => days)
      and not exists (select 1 from radar.article_state s where s.article_id = a.id and s.saved_at is not null)
      and not exists (select 1 from radar.idea_requests r where r.article_id = a.id);
  delete from radar.stories st where not exists (select 1 from radar.articles a where a.story_id = st.id);
  delete from radar.fetch_log where started_at < now() - interval '14 days';
end $$;
revoke all on function public.radar_cleanup() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Dashboard RPCs (approved users only)
-- ---------------------------------------------------------------------------
create or replace function public.radar_article_json(a radar.articles, read_at timestamptz, saved_at timestamptz,
                                                     pub_count int, art_count int, in_view bigint)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'url', a.url, 'title', a.title, 'summary', a.summary, 'image_url', a.image_url,
    'publisher', a.publisher, 'publisher_domain', a.publisher_domain, 'author', a.author,
    'published_at', a.published_at, 'discovered_at', a.discovered_at, 'story_id', a.story_id,
    'is_syndicated', a.is_syndicated, 'categories', a.categories, 'keywords', a.keywords,
    'feed_ids', a.feed_ids, 'read', read_at is not null, 'saved', saved_at is not null,
    'story_publishers', coalesce(pub_count, 1), 'story_articles', coalesce(art_count, 1),
    'in_view', coalesce(in_view, 1), 'opportunity_score', null);
$$;

create or replace function public.radar_feed(
  p_view text default 'all', p_category int default null, p_since timestamptz default null,
  p_until timestamptz default null, p_q text default null, p_sort text default 'newest',
  p_limit int default 40, p_offset int default 0, p_feed bigint default null, p_group boolean default true)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); res jsonb; q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not public.is_radar_user() then raise exception 'not authorized'; end if;
  with base as (
    select a, s.read_at, s.saved_at, st.publisher_count, st.article_count,
           coalesce(a.published_at, a.discovered_at) as ts, a.id, a.story_id, a.discovered_at
    from radar.articles a
    left join radar.article_state s on s.article_id = a.id and s.user_id = uid
    left join radar.stories st on st.id = a.story_id
    where s.dismissed_at is null
      and (p_category is null or a.categories @> array[p_category])
      and (p_feed is null or a.feed_ids @> array[p_feed])
      and (p_since is null or coalesce(a.published_at, a.discovered_at) >= p_since)
      and (p_until is null or coalesce(a.published_at, a.discovered_at) < p_until)
      and (q is null or a.fts @@ websearch_to_tsquery('english', q)
           or a.title ilike '%' || replace(replace(q, '%', '\%'), '_', '\_') || '%'
           or a.publisher ilike '%' || replace(replace(q, '%', '\%'), '_', '\_') || '%')
      and (p_view <> 'unread' or s.read_at is null)
      and (p_view <> 'saved' or s.saved_at is not null)
      and (p_view <> 'trending' or st.publisher_count >= 2)
  ), ranked as (
    select b.*,
      row_number() over (partition by coalesce(b.story_id, -b.id) order by b.ts desc, b.id desc) as rn,
      count(*) over (partition by coalesce(b.story_id, -b.id)) as in_view
    from base b
  ), page as (
    select * from ranked
    where rn = 1 or not p_group
    order by
      case when p_sort = 'oldest' then ts end asc,
      case when p_sort = 'coverage' then publisher_count end desc nulls last,
      case when p_sort = 'discovered' then discovered_at end desc,
      ts desc, id desc
    limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
  )
  select coalesce(jsonb_agg(public.radar_article_json(p.a, p.read_at, p.saved_at, p.publisher_count,
                                                      p.article_count, p.in_view)
           order by
             case when p_sort = 'oldest' then p.ts end asc,
             case when p_sort = 'coverage' then p.publisher_count end desc nulls last,
             case when p_sort = 'discovered' then p.discovered_at end desc,
             p.ts desc, p.id desc), '[]'::jsonb)
    into res from page p;
  return res;
end $$;
revoke all on function public.radar_feed(text,int,timestamptz,timestamptz,text,text,int,int,bigint,boolean) from public, anon;
grant execute on function public.radar_feed(text,int,timestamptz,timestamptz,text,text,int,int,bigint,boolean) to authenticated;

-- All articles in one story (for "N more sources")
create or replace function public.radar_story(p_story_id bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); res jsonb;
begin
  if not public.is_radar_user() then raise exception 'not authorized'; end if;
  select coalesce(jsonb_agg(public.radar_article_json(a, s.read_at, s.saved_at, null, null, null)
                  order by coalesce(a.published_at, a.discovered_at) desc), '[]'::jsonb)
    into res
    from radar.articles a
    left join radar.article_state s on s.article_id = a.id and s.user_id = uid
    where a.story_id = p_story_id;
  return res;
end $$;
revoke all on function public.radar_story(bigint) from public, anon;
grant execute on function public.radar_story(bigint) to authenticated;

-- How many articles arrived after a moment (for the "12 new articles" banner)
create or replace function public.radar_new_count(p_since timestamptz, p_category int default null)
returns int language plpgsql stable security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_radar_user() then raise exception 'not authorized'; end if;
  select count(*) into n from radar.articles a
    where a.discovered_at > p_since and not a.is_syndicated
      and (p_category is null or a.categories @> array[p_category]);
  return n;
end $$;
revoke all on function public.radar_new_count(timestamptz, int) from public, anon;
grant execute on function public.radar_new_count(timestamptz, int) to authenticated;

-- KPIs and right-sidebar data
create or replace function public.radar_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); today timestamptz; res jsonb;
begin
  if not public.is_radar_user() then raise exception 'not authorized'; end if;
  today := (date_trunc('day', now() at time zone 'America/New_York')) at time zone 'America/New_York';
  select jsonb_build_object(
    'new_today',     (select count(*) from radar.articles where discovered_at >= today),
    'total_articles',(select count(*) from radar.articles),
    'active_feeds',  (select count(*) from radar.feeds where enabled),
    'paused_feeds',  (select count(*) from radar.feeds where not enabled),
    'healthy_feeds', (select count(*) from radar.feeds where enabled and consecutive_failures = 0 and last_success_at is not null),
    'failing_feeds', (select count(*) from radar.feeds where enabled and consecutive_failures > 0),
    'last_sync',     (select max(last_success_at) from radar.feeds),
    'saved',         (select count(*) from radar.article_state where user_id = uid and saved_at is not null),
    'unread_today',  (select count(*) from radar.articles a where a.discovered_at >= today and not exists
                        (select 1 from radar.article_state s where s.article_id = a.id and s.user_id = uid and (s.read_at is not null or s.dismissed_at is not null))),
    'queued_ideas',  (select count(*) from radar.idea_requests where status = 'queued'),
    'emerging',      (select count(*) from radar.stories where last_seen_at > now() - interval '48 hours' and publisher_count >= 3),
    'opportunities', null,
    'top_stories', (select coalesce(jsonb_agg(x order by (x->>'publishers')::int desc, x->>'last_seen' desc), '[]'::jsonb) from (
        select jsonb_build_object('id', st.id, 'title', st.title, 'publishers', st.publisher_count,
               'articles', st.article_count, 'last_seen', st.last_seen_at, 'first_seen', st.first_seen_at) x
        from radar.stories st where st.last_seen_at > now() - interval '48 hours' and st.publisher_count >= 2
        order by st.publisher_count desc, st.last_seen_at desc limit 8) t),
    'top_keywords', (select coalesce(jsonb_agg(jsonb_build_object('keyword', k, 'count', c) order by c desc), '[]'::jsonb) from (
        select k, count(*) c from radar.articles a, unnest(a.keywords) k
        where a.discovered_at > now() - interval '24 hours' and not a.is_syndicated
        group by k order by c desc limit 15) t),
    'top_publishers', (select coalesce(jsonb_agg(jsonb_build_object('publisher', p, 'domain', d, 'count', c) order by c desc), '[]'::jsonb) from (
        select max(publisher) p, publisher_domain d, count(*) c from radar.articles
        where discovered_at > now() - interval '7 days' and publisher_domain is not null
        group by publisher_domain order by c desc limit 8) t),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'color', c.color,
                    'day', (select count(*) from radar.articles a where a.categories @> array[c.id] and a.discovered_at > now() - interval '24 hours'),
                    'unread', (select count(*) from radar.articles a where a.categories @> array[c.id] and a.discovered_at > now() - interval '7 days'
                                 and not exists (select 1 from radar.article_state s where s.article_id = a.id and s.user_id = uid and (s.read_at is not null or s.dismissed_at is not null))))
                    order by c.sort, c.name), '[]'::jsonb) from radar.categories c)
  ) into res;
  return res;
end $$;
revoke all on function public.radar_stats() from public, anon;
grant execute on function public.radar_stats() to authenticated;

-- Agent / machine-readable feed. Used by the radar-api edge function (API key)
-- and directly over SQL by agents with database access.
create or replace function public.radar_agent_feed(p_hours int default 24, p_category text default null,
                                                   p_q text default null, p_limit int default 100,
                                                   p_min_publishers int default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare res jsonb; q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if auth.role() not in ('service_role') and not public.is_radar_user() and session_user not in ('postgres') then
    raise exception 'not authorized';
  end if;
  select coalesce(jsonb_agg(row order by (row->>'story_publishers')::int desc, row->>'published_at' desc), '[]'::jsonb) into res from (
    select jsonb_build_object(
      'id', a.id, 'title', a.title, 'url', a.url, 'publisher', a.publisher, 'summary', a.summary,
      'published_at', a.published_at, 'discovered_at', a.discovered_at,
      'categories', (select coalesce(array_agg(c.name), '{}') from radar.categories c where c.id = any(a.categories)),
      'keywords', a.keywords, 'story_id', a.story_id,
      'story_publishers', coalesce(st.publisher_count, 1), 'story_articles', coalesce(st.article_count, 1),
      'story_first_seen', st.first_seen_at,
      'idea_requested', exists (select 1 from radar.idea_requests r where r.article_id = a.id)) as row
    from radar.articles a
    left join radar.stories st on st.id = a.story_id
    where a.discovered_at > now() - make_interval(hours => least(greatest(p_hours, 1), 720))
      and not a.is_syndicated
      and coalesce(st.publisher_count, 1) >= p_min_publishers
      and (p_category is null or exists (select 1 from radar.categories c where c.id = any(a.categories)
                                         and (c.slug = p_category or c.name ilike p_category)))
      and (q is null or a.fts @@ websearch_to_tsquery('english', q) or a.title ilike '%' || q || '%')
      and not exists (select 1 from radar.articles b where b.story_id = a.story_id and b.story_id is not null
                        and not b.is_syndicated and b.id < a.id
                        and b.discovered_at > now() - make_interval(hours => least(greatest(p_hours, 1), 720)))
    order by a.discovered_at desc
    limit least(greatest(p_limit, 1), 500)) t;
  return res;
end $$;
revoke all on function public.radar_agent_feed(int, text, text, int, int) from public, anon;
grant execute on function public.radar_agent_feed(int, text, text, int, int) to authenticated, service_role;
