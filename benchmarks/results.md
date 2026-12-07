# Match-history request counts

This compares `153856b` with the streaming search introduced in `a0b25ec`. The measured search and Worker files are byte-identical to the current versions. Both receive 1,000 match IDs per player, in pages of 100. The fixtures contain one shared game on the first page, one on the last page, or no shared games.

| Fixture | Before: calls before first result | Current: calls before first result | Before: total calls | Current: total calls |
| --- | ---: | ---: | ---: | ---: |
| shared-first-page | 23 | 3 | 23 | 23 |
| shared-last-page | 23 | 21 | 23 | 23 |
| no-shared-games | No result | No result | 22 | 22 |

Calls include match-ID pages and match-detail requests. Account resolution, network latency, rate-limit delays, and DOM painting are excluded. The old implementation finishes collecting shared IDs before requesting match details; the current one emits a shared match while histories are still being read. Each version returns the same result IDs.

For the first-page fixture, the first result becomes available after 3 match-history calls rather than 23. This is earlier result delivery, not a reduction in total requests or a claim about production response time. A match found near the end of a history has a smaller benefit.

## Repeated match lookup

Ten sequential lookups for one match produced one upstream request with an initially empty, in-memory implementation of the Cache API. Nine lookups were served from cache. No eviction or expiry occurred during this test. This result applies to repeated match-detail lookups; it does not represent all search traffic or guarantee cache retention in production.

## Evidence

- [Executable comparison](request-counts.mjs), using functions read directly from the two Git commits
- [Raw request counts](request-counts.csv)

Run `node benchmarks/request-counts.mjs` to verify the counts without contacting Riot. Raw output is saved under `tests/artifacts/`.
