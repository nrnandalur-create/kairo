-- Exact quote session per forward horizon. Do not invent dates for legacy
-- observations: evaluated_at is overwritten each time another horizon fills.
alter table public.verdict_history
  add column if not exists market_date_at_5d date,
  add column if not exists market_date_at_30d date,
  add column if not exists market_date_at_90d date;
