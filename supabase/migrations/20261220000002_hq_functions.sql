-- Bottega HQ functions. Browser RPCs check public.is_radar_user(); ingest is server-only.

create or replace function hq.assert_user() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_radar_user() then raise exception 'not authorized' using errcode = '42501'; end if;
end $$;
revoke all on function hq.assert_user() from public, anon, authenticated;

-- One queue line as JSON (joined with its order)
create or replace function hq.line_json(q hq.queue, o hq.orders) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', q.id, 'receipt_id', q.receipt_id, 'line_no', q.line_no, 'stage', q.stage, 'position', q.position,
    'notes', q.notes, 'updated_at', q.updated_at,
    'buyer', o.buyer_first_name, 'ship_by', o.ship_by, 'created_at', o.created_at, 'is_shipped', o.is_shipped,
    'canceled', o.canceled, 'buyer_note', o.buyer_note, 'is_gift', o.is_gift,
    'item', o.items -> (q.line_no - 1));
$$;
revoke all on function hq.line_json(hq.queue, hq.orders) from public, anon, authenticated;

-- Ingest (called by the hq-sync Edge Function only)
create or replace function public.hq_ingest(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; n_orders int := 0; n_new int := 0; win_start timestamptz; i int;
begin
  if p ? 'orders' then
    win_start := coalesce((p->>'window_start')::timestamptz, now() - interval '21 days');
    for r in select * from jsonb_array_elements(p->'orders') loop
      insert into hq.orders as o (receipt_id, buyer_first_name, etsy_status, is_shipped, created_at, ship_by, is_gift,
                                  gift_message, buyer_note, total, items, handled, canceled, synced_at)
      values ((r->>'receipt_id')::bigint, left(r->>'buyer_first_name', 40), r->>'status',
              coalesce((r->>'is_shipped')::boolean, false), (r->>'created_at')::timestamptz,
              (r->>'ship_by')::timestamptz, coalesce((r->>'is_gift')::boolean, false), r->>'gift_message',
              r->>'buyer_note', (r->>'total')::numeric, coalesce(r->'items', '[]'::jsonb),
              coalesce((r->>'handled')::boolean, false), coalesce((r->>'canceled')::boolean, false), now())
      on conflict (receipt_id) do update set
        buyer_first_name = excluded.buyer_first_name, etsy_status = excluded.etsy_status,
        is_shipped = excluded.is_shipped, ship_by = excluded.ship_by, is_gift = excluded.is_gift,
        gift_message = excluded.gift_message, buyer_note = excluded.buyer_note, total = excluded.total,
        items = excluded.items, handled = excluded.handled, canceled = excluded.canceled, synced_at = now();
      n_orders := n_orders + 1;
      -- queue lines for new receipts; first sync of an already shipped/completed order starts as shipped
      for i in 1 .. greatest(jsonb_array_length(coalesce(r->'items', '[]'::jsonb)), 1) loop
        insert into hq.queue (receipt_id, line_no, stage, position)
        values ((r->>'receipt_id')::bigint, i,
                case when coalesce((r->>'canceled')::boolean, false) then 'hold'
                     when coalesce((r->>'is_shipped')::boolean, false) or lower(coalesce(r->>'status','')) = 'completed'
                       then 'shipped'
                     when coalesce((r->>'handled')::boolean, false) then 'to_print'
                     else 'new' end,
                extract(epoch from coalesce((r->>'ship_by')::timestamptz, now())) + i)
        on conflict (receipt_id, line_no) do nothing;
        if found then n_new := n_new + 1; end if;
      end loop;
    end loop;
    -- receipts inside the window that Etsy no longer lists as paid: canceled or refunded
    update hq.orders set canceled = true
     where created_at >= win_start
       and receipt_id not in (select (x->>'receipt_id')::bigint from jsonb_array_elements(p->'orders') x);
    update hq.queue q set stage = 'shipped', updated_at = now()
      from hq.orders o where o.receipt_id = q.receipt_id and o.canceled and q.stage not in ('shipped');
  end if;

  if p ? 'printer' and jsonb_typeof(p->'printer') = 'object' then
    insert into hq.printers (name, status, updated_at)
    values (coalesce(p->'printer'->>'name', 'P1S'), p->'printer', now())
    on conflict (name) do update set status = excluded.status, updated_at = now();
  end if;
  if p ? 'printer_events' then
    insert into hq.printer_events (printer, at, event, job)
    select coalesce(e->>'printer','P1S'), (e->>'time')::timestamptz, e->>'event', e->>'job'
      from jsonb_array_elements(p->'printer_events') e
    on conflict do nothing;
  end if;
  if p ? 'snapshots' then
    insert into hq.snapshots (key, data, updated_at)
    select k, v, now() from jsonb_each(p->'snapshots') as s(k, v)
    on conflict (key) do update set data = excluded.data, updated_at = now();
  end if;
  insert into hq.snapshots (key, data, updated_at)
  values ('sync', jsonb_build_object('at', now(), 'orders', n_orders, 'new_lines', n_new,
                                     'source', coalesce(p->>'source','mac')), now())
  on conflict (key) do update set data = excluded.data, updated_at = now();
  return jsonb_build_object('ok', true, 'orders', n_orders, 'new_lines', n_new);
end $$;
revoke all on function public.hq_ingest(jsonb) from public, anon, authenticated;

-- Approved users: create / list / revoke ingest keys
create or replace function public.hq_create_ingest_key(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare k text := 'hq_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  perform hq.assert_user();
  insert into hq.ingest_keys (name, key_hash)
  values (left(coalesce(nullif(trim(p_name),''),'mac'), 80), encode(extensions.digest(k, 'sha256'), 'hex'));
  return k;
end $$;
revoke all on function public.hq_create_ingest_key(text) from public, anon;
grant execute on function public.hq_create_ingest_key(text) to authenticated;

-- Today screen: everything in one call
create or replace function public.hq_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb; tz text := 'America/New_York';
begin
  perform hq.assert_user();
  select jsonb_build_object(
    'now', now(),
    'open_lines', (select coalesce(jsonb_agg(hq.line_json(q, o) order by q.position), '[]')
                     from hq.queue q join hq.orders o using (receipt_id)
                    where q.stage not in ('shipped')),
    'month', (select jsonb_build_object(
                'orders', count(*) filter (where not canceled),
                'sales', coalesce(sum(total) filter (where not canceled), 0),
                'days', extract(day from now() at time zone tz))
                from hq.orders
               where created_at >= date_trunc('month', now() at time zone tz) at time zone tz),
    'week', (select jsonb_build_object('orders', count(*) filter (where not canceled),
                                       'sales', coalesce(sum(total) filter (where not canceled), 0))
               from hq.orders where created_at >= now() - interval '7 days'),
    'printers', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'status', status, 'updated_at', updated_at)), '[]')
                   from hq.printers),
    'snapshots', (select coalesce(jsonb_object_agg(key, data || jsonb_build_object('_updated_at', updated_at)), '{}')
                    from hq.snapshots),
    'activity', (select coalesce(jsonb_agg(a order by a.at desc), '[]')
                   from (select id, at, source, text, link from hq.activity order by at desc limit 8) a)
  ) into res;
  return res;
end $$;
revoke all on function public.hq_today() from public, anon;
grant execute on function public.hq_today() to authenticated;

-- Orders list (open first, then recent)
create or replace function public.hq_orders(p_days int default 45) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform hq.assert_user();
  return (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
    select o.*, (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'line_no', q.line_no, 'stage', q.stage)
                                            order by q.line_no), '[]')
                   from hq.queue q where q.receipt_id = o.receipt_id) as lines
      from hq.orders o
     where o.created_at >= now() - make_interval(days => least(greatest(p_days, 1), 400))) x);
end $$;
revoke all on function public.hq_orders(int) from public, anon;
grant execute on function public.hq_orders(int) to authenticated;

-- Queue lines (all stages; shipped ones from the last 14 days)
create or replace function public.hq_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform hq.assert_user();
  return (select coalesce(jsonb_agg(hq.line_json(q, o) order by q.position), '[]')
            from hq.queue q join hq.orders o using (receipt_id)
           where q.stage <> 'shipped' or q.updated_at > now() - interval '14 days');
end $$;
revoke all on function public.hq_queue() from public, anon;
grant execute on function public.hq_queue() to authenticated;

-- Change a line's stage / notes / position
create or replace function public.hq_queue_update(p_id bigint, p_stage text default null, p_notes text default null,
                                                  p_position double precision default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q hq.queue;
begin
  perform hq.assert_user();
  update hq.queue set
    stage = coalesce(p_stage, stage),
    notes = case when p_notes is null then notes else nullif(left(trim(p_notes), 500), '') end,
    position = coalesce(p_position, position),
    updated_at = now()
   where id = p_id returning * into q;
  if not found then raise exception 'no such queue line'; end if;
  return to_jsonb(q);
end $$;
revoke all on function public.hq_queue_update(bigint, text, text, double precision) from public, anon;
grant execute on function public.hq_queue_update(bigint, text, text, double precision) to authenticated;

-- Printer detail + recent plate events
create or replace function public.hq_printers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform hq.assert_user();
  return jsonb_build_object(
    'printers', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'status', status, 'updated_at', updated_at)), '[]')
                   from hq.printers),
    'events', (select coalesce(jsonb_agg(e order by e.at desc), '[]')
                 from (select printer, at, event, job from hq.printer_events order by at desc limit 40) e));
end $$;
revoke all on function public.hq_printers() from public, anon;
grant execute on function public.hq_printers() to authenticated;

-- Activity log entry (approved users, or Claude via SQL as postgres)
create or replace function public.hq_log(p_source text, p_text text, p_link text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> 'postgres' then perform hq.assert_user(); end if;
  insert into hq.activity (source, text, link)
  values (left(p_source, 40), left(p_text, 400), case when p_link ~ '^https://' then p_link end);
end $$;
revoke all on function public.hq_log(text, text, text) from public, anon;
grant execute on function public.hq_log(text, text, text) to authenticated;
