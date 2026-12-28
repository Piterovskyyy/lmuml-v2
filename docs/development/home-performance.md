# First visit and navigation

The guest home page loads the next round and season summary first. The browser requests the full editor, competition pages, rankings and detailed match views on demand. A failed page download leaves navigation and any mounted prediction draft available.

## What changed on first load

These numbers describe the earlier home page with competition charts. The current one, built around the player's place, has not been measured yet.

The comparison used a local production build of the fictional `portfolio-2026` season over HTTPS through Caddy, with the same backend on both sides. The baseline was the working build after the fixture and navigation fixes, before the loading changes. Numbers below are medians of three Lighthouse 13.8.0 runs per profile and build. The mobile profile is emulated. Results on a hosted site and physical phones can differ.

| Metric | Mobile before | Mobile after | Desktop before | Desktop after |
| --- | ---: | ---: | ---: | ---: |
| Performance score | 86 | 96 | 87 | 100 |
| Largest contentful paint | 3,349 ms | 2,747 ms | 687 ms | 571 ms |
| Cumulative layout shift | 0.130 | 0 | 0.257 | 0 |
| Total blocking time | 20 ms | 30 ms | 0 ms | 30 ms |

Mobile JavaScript transfer fell from 267,436 to 184,773 bytes. Total mobile transfer fell from 444,494 to 345,567 bytes. The browser made 19 requests instead of 14. Splitting the bundle reduced the initial payload while adding requests and a small increase in median blocking time. These measurements cover the combined changes, including font preloads and space reserved for the home page.

## Repeat the navigation check

1. Start the [portfolio demo](../../deploy/demo/README.md) with the release images. Open Home in a fresh Chrome session without signing in.
2. Record network requests across Competitions → Home → Statistics → Home → Ranking → My predictions → Account → Competitions → Home. Complete the sequence within 15 seconds without manually refreshing or importing new scores.
3. Filter requests by the season catalogue path ending in `/matches`. At both 390 and 1440 pixels, the local run went from six catalogue reads to one and from 30 total API requests to 25.
4. Repeat after the 15-second window or use Refresh. The browser should fetch the catalogue again. An incoming fixture or standings revision also invalidates the cached result.

The [browser cache](../../frontend/src/features/matches/api/season-catalog-cache.ts) keeps one public season in memory. It never contains private picks, rankings or session data. The [dialog cache](../../frontend/src/features/matches/api/match-detail-cache.ts) lives only while a match is open. Returning to the timeline after checking statistics reused the first events request in Chrome at 360 and 1440 pixels.
