# Review: Home, Scan, and Track Record

- **Home:** Sign in and save a ticker. The Watchlist briefing combines price alerts, upcoming earnings, and the largest daily moves among saved tickers. Earnings use the existing Finnhub key. Unavailable data is distinguished from an empty result.
- **Scan:** The original RSI ≤30 preset remains the default. Oversold + Rebounding looks for a previous completed session at RSI ≤30, then both a higher RSI and a higher close on the latest completed session. Each result shows what matched. This is a screen, not a trade recommendation.
- **Track Record:** 5-, 30-, and 90-day rows show evaluated sample counts. The SPY comparison uses only date-matched observations and shows its own sample count. The verdict card now labels the score Evidence strength, not a probability. See [benchmark methodology](track-record.md).

## Environment setup and verification

1. Use a staging Supabase project for a live-data preview. Apply the two additive migrations there, in this order:
   - `supabase/migrations/20261208052620_scan_rebound_columns.sql`
   - `supabase/migrations/20261208052624_verdict_market_dates.sql`
2. Run a new Scan after the first migration to collect rebound data. Old scans do not have previous-session fields. Without the migration the original preset still works and the rebound preset explains that data is unavailable.
3. Verify the scheduled, authenticated verdict evaluation job runs after the US market closes (22:00 UTC on weekdays). Fresh evaluations collect the dates needed for the SPY comparison. Legacy rows without dated prices remain stock-only; no backfill is assumed.
4. Verify signed-in Home with saved tickers, both Scan presets, and all three Track Record horizons on staging before releasing. Review provider errors as well as populated states.

The migration filenames match production migration history. No domain change is required.
