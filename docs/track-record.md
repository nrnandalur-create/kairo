# Track Record benchmark

The public Track Record reports the latest 5,000 verdict rows. For each 5-, 30-, and 90-day horizon, it reports the number of rows with valid prices and the average underlying stock price change. The benchmark uses only observations with both exact New York market dates and a Yahoo Finance SPY daily close on each date. It compares the stock average for that date-matched subset with the SPY average for the same subset; it never compares returns across different sample sizes. Stock prices are the original verdict quote and the evaluated quote. SPY uses closing marks on those dates, not the corresponding intraday stock timestamps. The comparison is price-only and not a simulated portfolio, trade, or total-return result.

## Release prerequisites for new benchmark observations

1. Run `supabase/migrations/20261208000200_verdict_market_dates.sql` against the intended Supabase environment through its normal migration process. The preview continues to report stock-only outcomes before that additive migration is present.
2. Confirm the authenticated `/api/cron?job=evaluate-verdicts` job runs after the US market close on trading days. The current Vercel configuration schedules open and close briefs only; it does not schedule this evaluation job. Preserve any existing external schedule, or configure one before release if there isn't one. The evaluator records the Finnhub quote's actual New York market date for each newly evaluated horizon and skips stale dates.
3. Verify that a new evaluation writes the corresponding `market_date_at_*` column and becomes comparable once SPY closes for both dates are available. If SPY is unavailable, the stock-only data still loads and the UI makes the missing comparison explicit.

Historical observations without horizon-specific dates are retained as stock-only data. The shared legacy `evaluated_at` is not a reliable market quote timestamp, so it is deliberately not used to infer a benchmark date. No backfill or scheduling change is performed by this code.
