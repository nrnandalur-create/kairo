# Research tools rollout

- **Saved scans:** in RSI Scan, choose a preset and sector, then open Saved scans and name it. Free includes one setup. Pro includes up to 25 and opt-in Home digests for newly matching tickers. The first completed comparison sets a baseline. Digests are in-app only.
- **Portfolio Stress Test:** run Portfolio Analyzer, then choose which positions to shock and enter a hypothetical price move. The output is arithmetic on the quoted holdings, not a forecast. Unpriced or unclassified positions are called out.
- **Earnings reactions:** the signed-in Home view summarizes recent reports in a supported watchlist. Reported numbers and estimates come from Finnhub; reactions use the same regular-session close dates for the stock and SPY. Unknown release timing or missing dates do not get a made-up result.

## Release checklist

1. Run `npm test` and `npm run build`. Check the three entry points on desktop and mobile with representative data and empty states.
2. Build a non-production Vercel preview from the reviewed commit. Apply the additive saved-scans migration before deploying the new application to production. It does not change the schema or write path for interactive scans.
3. Verify the saved-scan tables enable row-level security. App roles have no direct access; only the server role may call the saved-scan RPCs. Confirm the saved-scan endpoint rejects unauthenticated requests, and the existing scanner and Track Record still respond.
4. Confirm Vercel points the custom domain to the new production commit. The saved-scan job runs weekdays at 22:20 UTC. It skips fetching if no qualifying subscriber has opted in. It reuses a complete after-close manual snapshot when possible, or makes one bounded shared collection attempt.
5. A scheduled day without a sufficiently complete current-session snapshot will not advance the comparison. A day without new matches legitimately creates no digest. Inspect aggregate status and counts only; do not access individual watchlists or trigger real alerts to verify the release.

If the application is rolled back, keep the additive database tables intact so new saved scans are not lost. The previous deployment does not use them.
