# API-Football Pro integration

LMuML imports football data into PostgreSQL. Players browse results, match context, and statistics through the application API, so browsing uses no provider requests. Coverage and response validation determine what the app can display.

## Filling an archived season

After building the current backend JAR and applying migrations, run one foreground import at a time. This command uses the importer role and the configured API key. It works independently of the active game season.

```powershell
mise exec java node -- node scripts/sync-api-football.mjs --archive-details 2 2024 league 10
```

The last argument caps fixture requests per invocation (1–100). A separate status request checks the subscription when candidates exist. The importer reserves 20 daily requests, allows for the status call and stops on a missing or low daily balance. Provider counters can lag. Account for other jobs and concurrent traffic before choosing a cap. Free plans use one fixture per request with seven seconds between calls. Plans with a daily allowance of at least 7,500 use batches of up to 20.

Only seasons whose end date has passed qualify. Use `league` for league rounds starting with the earliest, `knockout` for the final stages starting with the final, or `all` for the whole season including qualifiers. Untouched fixtures take priority. Each batch fills missing sections in one transaction, preserves scores and existing details, and records the attempt. A fixture with missing coverage can be retried after 24 hours. Rerun with a fresh budget to continue.

## Running the worker

Build the backend, apply the Flyway migrations, import a provider season, and make it active in the admin workspace. The worker reads that selection from PostgreSQL and authenticates with the importer database role.

```powershell
mise exec -- node scripts/sync-api-football.mjs --watch-pro
```

For a container deployment, run the backend image as a separate worker with `SPRING_PROFILES_ACTIVE=api-football-pro-sync`, importer database credentials, and the API-Football configuration. This profile starts without an HTTP listener. Run one automatic sync mode for the active season. When the provider's season end date passes, the worker still refreshes the catalog once a day, so stages added after a draw resume the full sync.

The worker checks the subscription through `/status`. The configured minimum is an active plan with a daily allowance of 7,500 requests and more than 30 remaining. Low quota and HTTP 429 pause new imports. Account information stays outside the public API. The read-only portfolio demo uses fictional records and runs without a provider subscription. [Release procedure](../operations/release.md) · [Portfolio demo](../../deploy/demo/README.md)

## Implemented feeds

| Endpoint | Product use and refresh policy |
| --- | --- |
| `/leagues` and `/fixtures` | Refresh the active season's catalog and coverage daily. Fixture results support the schedule, league phase, and knockout bracket. A fixture with invalid fields is skipped and keeps its stored data while the others are saved. The organiser's panel shows how many fixtures the last import skipped, and names the stored ones when it can tell. A response with over a tenth of its fixtures invalid is rejected. An unfinished match listed under a new fixture ID keeps its betting round and picks, also when its old ID is still listed as cancelled. [Rules](../decisions/0010-offline-catalog-import.md#pominięty-mecz) |
| `/fixtures/rounds?dates=true` | Import official stage dates for the admin round builder once per UTC day. LMuML numbers rounds and selects their matches from its own catalog. The calendar and the fixtures share one spelling of the stage names used by the round builder, whatever letter case or surrounding spaces the provider sends. Two spellings of one stage in a single response are merged. Other names are stored as received. |
| `/fixtures?id=…` and `/fixtures?ids=…` | Refresh up to 20 known fixtures per request, including scores, status, and supported details. The worker checks every five minutes during the hour before kickoff, so that lineups arrive while picks are open, and about every 30 seconds during play. During the 24 hours before kickoff it looks for schedule changes once per quarter of an hour. Postponed, abandoned and unrecognized statuses are checked every five minutes in the same window. A published fixture without a kickoff time is checked once per quarter of an hour. A later refresh reflects post-match reports. When a full schedule import saves the final score first, the worker fetches the match details five minutes later. It asks at most three times, and only while the saved timeline is up to 15 minutes older than the score. After that, the usual half-hourly check applies until three hours after kickoff. |
| `/fixtures/events`, `/fixtures/lineups`, `/fixtures/players` | Load the timeline, starting elevens, benches, ratings, and individual match statistics. These dedicated paths can refresh one section. |
| `/fixtures/statistics` | Show team totals and, where covered from the 2024 season, each half. The worker requests `half=true` 135 minutes to 48 hours after kickoff once match totals exist, with up to three attempts at least two hours apart. |
| `/standings` | Refresh the supported single-table standings and retain a history of official positions after a league-phase matchday settles. |
| `/players/topscorers`, `/players/topassists`, `/players/topyellowcards`, `/players/topredcards` | Refresh the supported player leaderboards after a matchday. Empty responses and responses that conflict with the catalog leave the last accepted data in place. |
| `/fixtures/headtohead` and `/teams/statistics` | Show past meetings and season form for matches within seven days. The snapshots are refreshed after 48 hours for the pair and 24 hours for team form. |
| `/fixtures` with team and final-status filters | Show up to five recent results across competitions on the prediction card. Refresh at most once per 24 hours for a team. |
| `/standings` by team | Show the club's place in its domestic league on the prediction card for matches within seven days. Uses one request per club at most once per 24 hours. International tables, tables without games and split leagues with several ranks for one club are skipped. The card hides a place older than three days. |
| `/injuries` | Show fixture-specific availability within 48 hours of kickoff when coverage is available. Refresh after eight hours, in batches of up to 20 fixtures. Attempts for the same scope are at least two hours apart. |
| `/predictions` | Store the first valid pre-match 1/X/2 forecast for a published fixture's teams and kickoff. Fetch within 24 hours of kickoff and compare with players after picks close. An empty response can be retried after two hours. |
| `/teams` | Import the active season's club or national team profiles in bulk. Refresh after seven days with at most one attempt per UTC day. |
| `/venues` | Share stadium details across fixtures and club profiles, including neutral venues. Prioritize upcoming fixtures and refresh after 30 days, with at least 24 hours between attempts per venue. |
| `/players` by league, season, team, and page | Save a complete club-and-season statistics list in one operation after reading up to six pages. Each page uses one request. Refresh after a week or sooner after a completed match, with at least 24 hours between attempts per club. |
| `/players/squads` | Show a club's current squad, including players without a competition appearance. Refresh every seven days with at least 24 hours between attempts per club. |
| `/coachs` and `/trophies?coach=…` | Show coaching spells for the season and confirmed trophies shared across seasons. Refresh coaches after seven days and trophies after 30 days. |
| `/players/teams`, `/transfers`, and `/players/profiles` | Show a player's clubs, transfers, and biography. Refresh career sections after 14 days and biographical data after 90 days. |
| `/players/seasons` and `/players` by player, league, and season | Discover available years and fill up to three earlier seasons for the career chart. Keep a separate row for each club a player represented in a season. Refresh the year list after 30 days. |
| `/trophies` and `/sidelined` by player ID | Show dated trophies and absence history from shared player records. Batches cover up to 20 players, with single-player requests when needed. Refresh trophies after 30 days and absences after seven days. |

Fixture revisions over WebSocket tell the frontend when to refresh its REST data. Incomplete club statistics and partially returned player batches preserve earlier valid records. Historical absences and upcoming fixture availability use separate feeds.

## Request ledger and matchday example

`lmuml.api_football_pro_usage` reserves requests by kind and UTC day, including attempts the provider later rejects. The figures below cover the worker reservation ledger. `/status`, manual sync, CLI requests, and other apps may appear separately in the provider account dashboard. [Provider rate limits](https://www.api-football.com/news/post/how-ratelimit-works) · [Daily reset](https://www.api-football.com/terms)

| Worker request | UTC-day cap | Example with 18 fixtures |
| --- | ---: | ---: |
| Leagues and full fixture catalog | 3 + 3 | 2 |
| Stage calendar | 1 | 1 |
| Team profiles | 1 | 1 |
| Venues | 12 | 12 |
| Club player statistics | 72 | 72 |
| Current squads | 36 | 36 |
| Coaches | 36 | 36 |
| Coach trophies | 36 | 36 |
| Player teams | 120 | 120 |
| Player transfers | 120 | 120 |
| Player profiles | 60 | 60 |
| Player season lists | 60 | 60 |
| Historical player season statistics | 120 | 120 |
| Player trophies | 12 | 12 |
| Player absence history | 12 | 12 |
| Fixture detail batches | 900 | 556 |
| Half-by-half statistics | 36 | 18 |
| Standings | 2 | 2 |
| Player leaderboards | 4 | 4 |
| Head-to-head results | 36 | 18 |
| Recent team results | 36 | 36 |
| Team form | 72 | 36 |
| Domestic league positions | 36 | 36 |
| Fixture availability | 12 | 1 |
| Model forecasts | 36 | 18 |
| **Total** | **1,874** | **1,425** |

The example assumes four hours of fixture refreshes, 76 quarter-hourly schedule checks during the rest of the day, initial enrichment for 36 teams where applicable, two pages of player statistics per club, and coverage for availability and forecasts. Preview data uses 145 of those requests. Reusing fresh records reduces the total. Full batches for player trophies or absences can cover up to 240 players within each 12-request cap.

An operator can also refresh the four leaderboard categories for a season that is already in the database.

```powershell
mise exec -- node scripts/sync-api-football.mjs --league 2 --season 2024 --leaderboards
```

## Admin monitoring and missing match details

Open `/admin`, select a season and expand **Centrum API-Football**. The authenticated sync status endpoint reads PostgreSQL only. Opening or refreshing the panel never contacts the provider.

- **Account** shows the last observed provider balance from this UTC day. A missing reading is unknown. Other applications and command-line imports can change the balance between observations.
- **Reservations** show the Pro worker and manual queue separately. Each reserves capacity before making a request. Manual synchronization has a shared cap of four requests per UTC day. The Pro budget is the sum of the individual request caps.
- **Traffic** counts observed calls from the two worker profiles, including failed attempts. The seven-day chart excludes status checks. The endpoint breakdown includes status checks. The incident list shows up to 15 recent failures and automatic retry attempts. A Pro retry matches a previously failed HTTP request in the same running process, with up to 500 pending request identifiers in memory. Restarting clears those identifiers. The journal stores endpoint names, counts, status codes and timestamps. It excludes query strings, response bodies and credentials. Workers prune rows older than 30 days when recording traffic.
- **Coverage** counts finished fixtures with matching participants. Both sides must be present for player stats, team statistics and lineups. An event snapshot can contain no events. Coverage measures stored sections and does not guarantee every individual metric is available.
- **Forecast** estimates live scores for the next scheduled Warsaw matchday. Kickoffs share batches of up to 20 fixtures, refreshed every 30 seconds over a modelled 120-minute window. This excludes optional enrichment, pre-match and post-match traffic, pauses, extra time and provider throttling.

Run the manual worker with `mise exec java node -- node scripts/run-backend.mjs --manual-sync-worker`. The **Uzupełnij braki** action queues one CSRF-protected `POST /api/admin/seasons/{seasonCode}/sync-status/DETAILS`. It selects finished provider fixtures with missing supported sections, newest untried fixtures first. A single call covers one match unless a daily quota of at least 7,500 has been observed today, in which case the worker can batch up to 20. A validated response writes only missing sections and leaves the score untouched. Each processed match then waits 24 hours before becoming eligible again, including when a section was unavailable. The dashboard shows the resulting coverage. A successful request alone does not guarantee new data.

## Provider verification

Historical responses on a Free account confirmed paginated player data, team profiles and squads, career changes, venue metadata, trophy and absence batches, and text percentages in 1/X/2 forecasts. Samples also showed missing fields, tied forecast percentages, and batch order that differed from the request. The importer validates these cases before persisting records.

Free-plan checks rejected the 2026 season and selected `last` and fixture-batch filters. Before using Pro in production, verify the active season's coverage, a multi-fixture request, club standings requested by team, and the current player leaderboards on the target account. CI uses local fixture data for the deployment rehearsal.

[Provider API reference](https://www.api-football.com/documentation-v3) · [Request optimization](https://www.api-football.com/news/post/how-to-optimize-api-sports-calls-and-quota-usage)
