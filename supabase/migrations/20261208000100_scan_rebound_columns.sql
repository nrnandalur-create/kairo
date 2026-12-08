-- Optional completed-session data for the rebound preset. Old jobs remain
-- readable, and the API falls back to base results until these columns exist.
ALTER TABLE public.scan_results
  ADD COLUMN IF NOT EXISTS candle_date date,
  ADD COLUMN IF NOT EXISTS previous_price numeric,
  ADD COLUMN IF NOT EXISTS previous_rsi numeric;
