-- Additive rollout: the old save/claim/evaluate RPCs and existing manual scanner
-- remain callable. New APIs use v2 RPCs where capabilities differ.
alter table public.saved_scans
  add column rules jsonb not null default '[]'::jsonb check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 8),
  add column earnings_only boolean not null default false;

alter table public.saved_scans drop constraint saved_scans_preset_check;
alter table public.saved_scans add constraint saved_scans_preset_check
  check (preset in ('oversold','rebounding') or (preset = 'custom' and (jsonb_array_length(rules) > 0 or sector is not null or earnings_only)));
alter table public.saved_scans add constraint saved_scans_non_earnings_alerts
  check (not (earnings_only and alerts_enabled));

create function public.create_saved_scan_v2(
  p_user uuid, p_name text, p_preset text, p_sector text, p_alerts boolean,
  p_is_pro boolean, p_rules jsonb, p_earnings_only boolean
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('kairo:saved-scan:' || p_user::text, 0));
  if (not p_is_pro and (p_alerts or p_preset = 'custom' or p_earnings_only or jsonb_array_length(p_rules) > 0))
    or (p_earnings_only and p_alerts)
    or (select count(*) from public.saved_scans where user_id = p_user) >= 25
    or (not p_is_pro and exists (
      select 1 from public.saved_scans where user_id = p_user and preset <> 'custom'
        and rules = '[]'::jsonb and not earnings_only
    )) then return null; end if;
  insert into public.saved_scans (user_id, name, preset, sector, alerts_enabled, alerts_enabled_at, rules, earnings_only)
    values (p_user, p_name, p_preset, p_sector, p_alerts, case when p_alerts then now() end, p_rules, p_earnings_only)
    returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.create_saved_scan_v2(uuid,text,text,text,boolean,boolean,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.create_saved_scan_v2(uuid,text,text,text,boolean,boolean,jsonb,boolean) to service_role;

-- Rich metrics use the SAME chart observations as the nightly simple scan.
-- Only require this pass when an opted-in scan actually needs extra metrics;
-- RSI/price-only rules can still reuse the existing complete manual snapshot.
create function public.claim_saved_scan_job_v2(
  p_session date, p_close timestamptz, p_total integer, p_overrides text[]
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_include_rules boolean;
declare v_legacy_status text;
declare v_status text;
begin
  select bool_or(exists (
    select 1 from jsonb_array_elements(rules) r where r->>'field' not in ('rsi','price')
  )) into v_include_rules from public.saved_scans
    where alerts_enabled and not earnings_only and kairo_scan_private.saved_scan_pro(user_id, p_overrides);
  if v_include_rules is null then return jsonb_build_object('status', 'no-subscribers'); end if;
  if not v_include_rules then
    v_legacy_status := public.claim_saved_scan_job(p_session, p_close, p_total, p_overrides);
    return jsonb_build_object('status', v_legacy_status, 'include_rules', false);
  end if;

  insert into public.saved_scan_snapshots (session_date, status, total)
    values (p_session, 'running', p_total) on conflict do nothing;
  if found then return jsonb_build_object('status', 'start', 'include_rules', true); end if;

  -- Never replace a completed snapshot, even if a custom alert was only
  -- enabled after a simple scan claimed this session.
  select status into v_status from public.saved_scan_snapshots where session_date = p_session;
  return jsonb_build_object('status', case when v_status = 'done' then 'reuse' else 'already-claimed' end,
    'include_rules', true);
end;
$$;
revoke execute on function public.claim_saved_scan_job_v2(date,timestamptz,integer,text[]) from public, anon, authenticated;
grant execute on function public.claim_saved_scan_job_v2(date,timestamptz,integer,text[]) to service_role;

-- Keep unknown data unknown. A known rule mismatch still proves a
-- nonmatch even when another indicator is unavailable (SQL FALSE AND NULL).
create function kairo_scan_private.saved_scan_rule_result(p_row jsonb, p_rules jsonb)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select case
    when coalesce(bool_or(result = false), false) then false
    when coalesce(bool_or(result is null), false) then null
    else true end
  from (
    select case
      when jsonb_typeof(p_row -> (rule->>'field')) is distinct from 'number'
        or jsonb_typeof(rule->'value') is distinct from 'number' then null
      when rule->>'op' = 'gte' then (p_row ->> (rule->>'field'))::numeric >= (rule->>'value')::numeric
      when rule->>'op' = 'lte' then (p_row ->> (rule->>'field'))::numeric <= (rule->>'value')::numeric
      else null end as result
    from jsonb_array_elements(p_rules) rule
  ) rules
$$;
revoke execute on function kairo_scan_private.saved_scan_rule_result(jsonb,jsonb) from public, anon, authenticated;
grant execute on function kairo_scan_private.saved_scan_rule_result(jsonb,jsonb) to service_role;

create function public.evaluate_saved_scan_digests_v2(p_session date, p_semis text[], p_overrides text[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  s public.saved_scans;
  v_evaluated text[];
  v_matches text[];
  v_added text[];
  v_total integer;
  v_results jsonb;
  v_created integer := 0;
begin
  select total, results into v_total, v_results from public.saved_scan_snapshots where session_date = p_session and status = 'done';
  if v_total is null or
     (select count(*) from jsonb_array_elements(v_results) x where x->>'candle_date' = p_session::text
       and jsonb_typeof(x->'price') = 'number') < ceil(v_total * 0.80) then return 0; end if;

  for s in select * from public.saved_scans
    where alerts_enabled and not earnings_only and (last_session is null or last_session < p_session)
      and kairo_scan_private.saved_scan_pro(user_id, p_overrides)
    order by id for update
  loop
    select coalesce(array_agg(ticker order by ticker) filter (where is_match is not null), '{}'),
           coalesce(array_agg(ticker order by ticker) filter (where is_match), '{}')
      into v_evaluated, v_matches
      from (
        select x->>'ticker' as ticker,
          (case when s.preset = 'oversold' then (x->>'rsi')::numeric <= 30
            when s.preset = 'rebounding' then (
              (x->>'previous_rsi')::numeric <= 30 and (x->>'rsi')::numeric > (x->>'previous_rsi')::numeric
                and (x->>'price')::numeric > (x->>'previous_price')::numeric
            )
            else true end) and kairo_scan_private.saved_scan_rule_result(x, s.rules) as is_match
        from jsonb_array_elements(v_results) x
        where x->>'candle_date' = p_session::text
          and (s.sector is null
            or (s.sector = 'Semiconductors' and x->>'ticker' = any(p_semis))
            or (s.sector <> 'Semiconductors' and x->>'sector' = s.sector))
      ) result;

    if cardinality(v_evaluated) = 0 then continue; end if;

    select coalesce(array_agg(ticker order by ticker), '{}') into v_added
      from unnest(v_matches) t(ticker)
      where ticker = any(s.compared_tickers) and not (ticker = any(s.matched_tickers));

    if cardinality(v_added) > 0 then
      insert into public.saved_scan_digests (scan_id, user_id, session_date, tickers)
      values (s.id, s.user_id, p_session, v_added) on conflict do nothing;
      if found then v_created := v_created + 1; end if;
    end if;

    update public.saved_scans set
      last_session = p_session,
      compared_tickers = array(select distinct t from unnest(s.compared_tickers || v_evaluated) t),
      matched_tickers = v_matches || array(select t from unnest(s.matched_tickers) t where not (t = any(v_evaluated)))
    where id = s.id;
  end loop;
  return v_created;
end;
$$;
revoke execute on function public.evaluate_saved_scan_digests_v2(date,text[],text[]) from public, anon, authenticated;
grant execute on function public.evaluate_saved_scan_digests_v2(date,text[],text[]) to service_role;

-- A code rollback cannot misclassify custom alerts as rebound scans.
create or replace function public.evaluate_saved_scan_digests(p_session date,p_semis text[],p_overrides text[])
returns integer language sql security invoker set search_path = '' as $$
  select public.evaluate_saved_scan_digests_v2(p_session,p_semis,p_overrides)
$$;

-- At most one result per active scan, without a global row cap that would
-- cause rarely matching scans to disappear behind noisier scans' history.
create function public.latest_saved_scan_digests(p_user uuid)
returns table(scan_id uuid,session_date date,tickers text[]) language sql stable security invoker set search_path = '' as $$
  select s.id, latest.session_date, latest.tickers
  from public.saved_scans s cross join lateral (
    select d.session_date,d.tickers from public.saved_scan_digests d
    where d.scan_id = s.id and d.user_id = p_user and d.created_at >= s.alerts_enabled_at
    order by d.session_date desc limit 1
  ) latest
  where s.user_id = p_user and s.alerts_enabled and not s.earnings_only
  order by latest.session_date desc,s.id limit 25
$$;
revoke execute on function public.latest_saved_scan_digests(uuid) from public, anon, authenticated;
grant execute on function public.latest_saved_scan_digests(uuid) to service_role;
