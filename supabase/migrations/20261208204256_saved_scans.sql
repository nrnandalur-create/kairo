-- Scheduled results are isolated; no schema or write-path changes to existing scan jobs.
create table public.saved_scan_snapshots (
  session_date date primary key,
  status text not null check (status in ('running', 'done', 'failed')),
  total integer not null check (total > 0),
  results jsonb not null default '[]'::jsonb check (jsonb_typeof(results) = 'array')
);
alter table public.saved_scan_snapshots enable row level security;
revoke all on public.saved_scan_snapshots from public, anon, authenticated;
grant select, insert, update on public.saved_scan_snapshots to service_role;

create table public.saved_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  preset text not null check (preset in ('oversold', 'rebounding')),
  sector text,
  alerts_enabled boolean not null default false,
  alerts_enabled_at timestamptz,
  created_at timestamptz not null default now(),
  last_session date,
  compared_tickers text[] not null default '{}',
  matched_tickers text[] not null default '{}'
);
create index saved_scans_user_idx on public.saved_scans (user_id, created_at);
create index saved_scans_alerts_idx on public.saved_scans (user_id) where alerts_enabled;
alter table public.saved_scans enable row level security;
revoke all on public.saved_scans from public, anon, authenticated;
grant select, insert, update, delete on public.saved_scans to service_role;

create table public.saved_scan_digests (
  scan_id uuid not null references public.saved_scans(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_date date not null,
  created_at timestamptz not null default statement_timestamp(),
  tickers text[] not null check (cardinality(tickers) > 0),
  primary key (scan_id, session_date)
);
create index saved_scan_digests_user_idx on public.saved_scan_digests (user_id, session_date desc);
alter table public.saved_scan_digests enable row level security;
revoke all on public.saved_scan_digests from public, anon, authenticated;
grant select, insert on public.saved_scan_digests to service_role;

-- API verifies the JWT and plan before invoking this service-only RPC.
-- An advisory transaction lock serializes concurrent saves for an account.
create function public.create_saved_scan(p_user uuid, p_name text, p_preset text, p_sector text, p_alerts boolean, p_is_pro boolean)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('kairo:saved-scan:' || p_user::text, 0));
  if (not p_is_pro and p_alerts) or
     (select count(*) from public.saved_scans where user_id = p_user) >= (case when p_is_pro then 25 else 1 end) then
    return null;
  end if;
  insert into public.saved_scans (user_id, name, preset, sector, alerts_enabled, alerts_enabled_at)
  values (p_user, p_name, p_preset, p_sector, p_alerts, case when p_alerts then now() end) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.create_saved_scan(uuid, text, text, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.create_saved_scan(uuid, text, text, text, boolean, boolean) to service_role;

-- Read auth.users from a narrowly scoped boolean helper, not from the API.
-- This is called exclusively by service-role RPCs; never grant to app users.
create schema if not exists kairo_scan_private;
revoke all on schema kairo_scan_private from public, anon, authenticated;
grant usage on schema kairo_scan_private to service_role;

create function kairo_scan_private.saved_scan_pro(p_user uuid, p_overrides text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select lower(u.email) = any(p_overrides)
      or s.subscription_status = 'active'
      or (s.subscription_status = 'past_due' and s.grace_period_end > now())
      or (s.subscription_status = 'canceled' and s.current_period_end > now())
    from auth.users u
    left join public.user_subscriptions s on u.id = s.user_id
    where u.id = p_user
  ), false)
$$;
revoke execute on function kairo_scan_private.saved_scan_pro(uuid, text[]) from public, anon, authenticated;
grant execute on function kairo_scan_private.saved_scan_pro(uuid, text[]) to service_role;

create function public.claim_saved_scan_job(p_session date, p_close timestamptz, p_total integer, p_overrides text[])
returns text language plpgsql security invoker set search_path = '' as $$
declare v_status text;
begin
  if not exists (
    select 1 from public.saved_scans where alerts_enabled and kairo_scan_private.saved_scan_pro(user_id, p_overrides)
  ) then return 'no-subscribers'; end if;

  -- Materialize a complete manual snapshot atomically. A concurrent manual
  -- refresh cannot overwrite this private copy, or mix two jobs in it.
  insert into public.saved_scan_snapshots (session_date, status, total, results)
    select p_session, 'done', j.total, snapshot.rows
    from public.scan_jobs j
    cross join lateral (
      select count(*) as count, jsonb_agg(to_jsonb(r) - 'id' - 'job_id' - 'scan_date' - 'created_at' - 'company_name') as rows
      from public.scan_results r where r.job_id = j.id and r.candle_date = p_session and r.rsi is not null
    ) snapshot
    where j.scan_date = p_session and j.started_at >= p_close and j.status = 'done'
      and j.processed >= ceil(j.total * 0.80) and snapshot.count >= ceil(j.total * 0.80)
    order by j.completed_at desc limit 1
    on conflict do nothing;
  if found then return 'reuse'; end if;

  insert into public.saved_scan_snapshots (session_date, status, total)
  values (p_session, 'running', p_total)
  on conflict do nothing;
  if found then return 'start'; end if;

  select status into v_status from public.saved_scan_snapshots where session_date = p_session;
  return case when v_status = 'done' then 'reuse' else 'already-claimed' end;
end;
$$;
revoke execute on function public.claim_saved_scan_job(date, timestamptz, integer, text[]) from public, anon, authenticated;
grant execute on function public.claim_saved_scan_job(date, timestamptz, integer, text[]) to service_role;

create function public.evaluate_saved_scan_digests(p_session date, p_semis text[], p_overrides text[])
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
     (select count(*) from jsonb_to_recordset(v_results) as r(candle_date date, rsi numeric)
       where candle_date = p_session and rsi is not null) < ceil(v_total * 0.80) then
    return 0;
  end if;

  for s in
    select * from public.saved_scans
    where alerts_enabled and (last_session is null or last_session < p_session)
      and kairo_scan_private.saved_scan_pro(user_id, p_overrides)
    order by id for update
  loop
    -- Preserve the last known state for unavailable/stale symbols instead of
    -- treating missing data as a nonmatch. An unknown ticker never alerts on
    -- its first observation, even if other tickers already have a baseline.
    select coalesce(array_agg(ticker order by ticker), '{}'),
           coalesce(array_agg(ticker order by ticker) filter (where is_match), '{}')
      into v_evaluated, v_matches
      from (
        select ticker, case when s.preset = 'oversold' then rsi <= 30
          else previous_rsi <= 30 and rsi > previous_rsi and price > previous_price end as is_match
        from jsonb_to_recordset(v_results) as r(ticker text, sector text, candle_date date,
          rsi numeric, price numeric, previous_rsi numeric, previous_price numeric)
        where candle_date = p_session and rsi is not null
          and (s.sector is null or
               (s.sector = 'Semiconductors' and ticker = any(p_semis)) or
               (s.sector <> 'Semiconductors' and sector = s.sector))
          and (s.preset <> 'rebounding' or (previous_rsi is not null and previous_price > 0 and price is not null))
      ) result;

    if cardinality(v_evaluated) = 0 then continue; end if;

    select coalesce(array_agg(ticker order by ticker), '{}') into v_added
    from unnest(v_matches) t(ticker)
    where ticker = any(s.compared_tickers) and not (ticker = any(s.matched_tickers));

    if cardinality(v_added) > 0 then
      insert into public.saved_scan_digests (scan_id, user_id, session_date, tickers)
      values (s.id, s.user_id, p_session, v_added)
      on conflict do nothing;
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
revoke execute on function public.evaluate_saved_scan_digests(date, text[], text[]) from public, anon, authenticated;
grant execute on function public.evaluate_saved_scan_digests(date, text[], text[]) to service_role;
