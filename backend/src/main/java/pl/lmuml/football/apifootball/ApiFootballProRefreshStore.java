package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballSnapshot.Endpoint;

final class ApiFootballProRefreshStore {
    private static final Duration TEAM_PROFILE_FRESHNESS = Duration.ofDays(7);
    private static final Duration TEAM_PLAYERS_FRESHNESS = Duration.ofDays(7);
    private static final Duration TEAM_PLAYERS_RETRY = Duration.ofDays(1);
    private static final Duration TEAM_SQUAD_FRESHNESS = Duration.ofDays(7);
    private static final Duration TEAM_SQUAD_RETRY = Duration.ofDays(1);
    private static final int HALF_STATISTICS_START_YEAR = 2024;
    private static final int HALF_STATISTICS_FIXTURE_LIMIT = 3;
    private static final Duration HALF_STATISTICS_RETRY = Duration.ofHours(2);
    private final JdbcClient jdbc;

    ApiFootballProRefreshStore(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<Season> activeSeason(Instant now) {
        var day = now.atOffset(ZoneOffset.UTC).toLocalDate();
        return jdbc.sql("""
                SELECT s.id, c.api_football_id, s.start_year, s.coverage ->> 'standings' = 'true',
                       s.coverage ->> 'top_scorers' = 'true', s.coverage ->> 'top_assists' = 'true',
                       s.coverage ->> 'top_cards' = 'true', s.coverage ->> 'injuries' = 'true',
                       s.coverage ->> 'players' = 'true'
                FROM lmuml.active_season active
                JOIN lmuml.seasons s ON s.id = active.season_id
                JOIN lmuml.competitions c ON c.id = s.competition_id
                WHERE s.code = concat('api-football-', c.api_football_id, '-', s.start_year)
                  AND (s.ends_on IS NULL OR s.ends_on >= :day - 2
                      -- The provider may move the end date only after the next stage is drawn.
                      OR NOT EXISTS (SELECT 1 FROM lmuml.api_football_snapshots
                          WHERE endpoint = 'fixtures' AND league_id = c.api_football_id
                            AND season = s.start_year AND captured_at >= :dayStart)
                      OR EXISTS (SELECT 1 FROM lmuml.matches
                          WHERE season_id = s.id AND kickoff_at >= :now - interval '2 days'))
                """).param("day", day).param("dayStart", day.atStartOfDay().atOffset(ZoneOffset.UTC))
                .param("now", now.atOffset(ZoneOffset.UTC))
                .query((row, index) -> new Season(row.getObject(1, UUID.class), row.getLong(2),
                        row.getInt(3), row.getBoolean(4), row.getBoolean(5),
                        row.getBoolean(6), row.getBoolean(7), row.getBoolean(8), row.getBoolean(9))).optional();
    }

    // The provider can correct a postponed, abandoned or unknown status, or a missing kickoff, the same evening.
    // An earlier kickoff announced during the day must reach the prediction deadline before the next daily catalog.
    // Fixtures outside the last hour join one request per quarter of an hour, so that they cannot use up the daily limit.
    List<Long> fixturesToRefresh(UUID season, Instant now) {
        return jdbc.sql("""
                SELECT api_football_id FROM lmuml.matches
                WHERE season_id = :season AND api_football_id IS NOT NULL
                  AND (kickoff_at BETWEEN :now - interval '4 hours' AND :now + interval '24 hours'
                    OR (kickoff_at IS NULL AND id IN (
                        SELECT match_id FROM lmuml.betting_round_matches
                        JOIN lmuml.betting_round_groups USING (season_id, group_key)
                        JOIN lmuml.betting_rounds round ON round.id = betting_round_id
                        WHERE round.published_at IS NOT NULL)))
                  AND (
                    (provider_status IN ('NS', '1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT', 'SUSP')
                        AND kickoff_at <= :now)
                    OR (provider_status NOT IN ('FT', 'AET', 'PEN', 'CANC', 'AWD', 'WO')
                        AND (provider_observed_at IS NULL OR provider_observed_at <= :now - interval '5 minutes')
                        AND (kickoff_at <= :now + interval '60 minutes' OR NOT EXISTS (
                            SELECT 1 FROM lmuml.api_football_pro_usage WHERE kind = 'FIXTURE_DETAILS'
                              AND last_reserved_at >= date_bin('15 minutes', :now, TIMESTAMPTZ '2000-01-01 00:00Z'))))
                    OR (provider_status IN ('FT', 'AET', 'PEN')
                        AND (provider_observed_at IS NULL
                             OR (provider_observed_at <= :now - interval '30 minutes'
                                 AND provider_observed_at < kickoff_at + interval '3 hours')
                             -- A full schedule import saved the result without its timeline. Every response moves
                             -- the result's time forward, so a timeline that stays invalid stops after a few requests.
                             OR (provider_observed_at <= :now - interval '5 minutes'
                                 AND EXISTS (SELECT 1 FROM lmuml.match_event_snapshots events
                                     WHERE events.match_id = matches.id
                                       AND events.captured_at < matches.provider_observed_at
                                       AND events.captured_at >= matches.provider_observed_at - interval '15 minutes'))))
                  )
                ORDER BY (kickoff_at <= :now) IS TRUE DESC, provider_observed_at ASC NULLS FIRST, kickoff_at, api_football_id
                LIMIT 20
                """).param("season", season).param("now", now.atOffset(ZoneOffset.UTC))
                .query(Long.class).list();
    }

    Optional<FixtureReference> nextFixtureHalfStatistics(Season season, Instant now) {
        if (season.year() < HALF_STATISTICS_START_YEAR) return Optional.empty();

        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                SELECT m.id, m.api_football_id
                FROM lmuml.matches m
                JOIN lmuml.seasons season ON season.id = m.season_id
                LEFT JOIN lmuml.match_half_statistics_attempts tried ON tried.match_id = m.id
                    AND tried.home_team_id = m.home_team_id AND tried.away_team_id = m.away_team_id
                WHERE m.season_id = :season AND m.api_football_id IS NOT NULL
                  AND season.coverage->'fixtures'->>'statistics_fixtures' = 'true'
                  AND m.provider_status IN ('FT', 'AET', 'PEN')
                  AND m.kickoff_at BETWEEN :now - interval '48 hours' AND :now - interval '135 minutes'
                  AND (tried.match_id IS NULL OR (tried.attempts < :fixtureLimit AND tried.attempted_at <= :retryAfter))
                  AND EXISTS (SELECT 1 FROM lmuml.match_statistics home
                    JOIN lmuml.match_statistics away ON away.match_id = home.match_id
                        AND away.side = 'AWAY' AND away.team_id = m.away_team_id
                        AND away.captured_at = home.captured_at
                    WHERE home.match_id = m.id AND home.side = 'HOME' AND home.team_id = m.home_team_id)
                  AND (SELECT count(*) FROM lmuml.match_half_statistics home
                    JOIN lmuml.match_half_statistics away ON away.match_id = home.match_id
                        AND away.period = home.period AND away.side = 'AWAY' AND away.team_id = m.away_team_id
                        AND away.captured_at = home.captured_at
                    WHERE home.match_id = m.id AND home.side = 'HOME' AND home.team_id = m.home_team_id) < 2
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                    WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                ORDER BY tried.attempted_at NULLS FIRST, m.kickoff_at DESC, m.id
                LIMIT 1
                """).param("season", season.id()).param("now", at)
                .param("fixtureLimit", HALF_STATISTICS_FIXTURE_LIMIT).param("retryAfter", at.minus(HALF_STATISTICS_RETRY))
                .param("day", at.toLocalDate()).param("kind", RequestKind.FIXTURE_HALF_STATISTICS.name())
                .param("dailyMax", RequestKind.FIXTURE_HALF_STATISTICS.dailyMax())
                .query((row, index) -> new FixtureReference(row.getObject("id", UUID.class), row.getLong("api_football_id")))
                .optional();
    }

    boolean claimFixtureHalfStatistics(UUID season, UUID match, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.match_half_statistics_attempts AS stored
                    (match_id, home_team_id, away_team_id, attempted_at, attempts)
                SELECT id, home_team_id, away_team_id, :at, 1
                FROM lmuml.matches
                WHERE id = :match AND season_id = :season AND provider_status IN ('FT', 'AET', 'PEN')
                ON CONFLICT (match_id) DO UPDATE SET
                    home_team_id = EXCLUDED.home_team_id, away_team_id = EXCLUDED.away_team_id,
                    attempted_at = EXCLUDED.attempted_at,
                    attempts = CASE WHEN (stored.home_team_id, stored.away_team_id)
                            = (EXCLUDED.home_team_id, EXCLUDED.away_team_id) THEN stored.attempts + 1 ELSE 1 END
                WHERE (stored.home_team_id, stored.away_team_id) <> (EXCLUDED.home_team_id, EXCLUDED.away_team_id)
                    OR (stored.attempts < :fixtureLimit AND stored.attempted_at <= :retryAfter)
                """).param("match", match).param("season", season).param("at", at)
                .param("fixtureLimit", HALF_STATISTICS_FIXTURE_LIMIT).param("retryAfter", at.minus(HALF_STATISTICS_RETRY))
                .update() == 1;
    }

    boolean matchdaySettled(UUID season, Instant now, boolean leaguePhaseOnly) {
        return jdbc.sql("""
                WITH relevant_matches AS (
                    SELECT provider_status, kickoff_at FROM lmuml.matches
                    WHERE season_id = :season
                      AND (NOT :leaguePhaseOnly OR api_round ~ '^League Stage( - [0-9]+)?$')
                      AND kickoff_at BETWEEN :now - interval '72 hours' AND :now
                )
                SELECT EXISTS (SELECT 1 FROM relevant_matches WHERE provider_status IN ('FT', 'AET', 'PEN'))
                   AND NOT EXISTS (SELECT 1 FROM relevant_matches
                       WHERE kickoff_at > :now - interval '3 hours'
                          OR (kickoff_at > :now - interval '12 hours'
                              AND provider_status NOT IN ('FT', 'AET', 'PEN', 'AWD', 'WO', 'PST', 'CANC', 'ABD')))
                """).param("season", season).param("now", now.atOffset(ZoneOffset.UTC))
                .param("leaguePhaseOnly", leaguePhaseOnly)
                .query(Boolean.class).single();
    }

    // A UTC quota reset is not a new matchday. Each feed has its own last successful import.
    boolean refreshedAfterMatchday(Season season, Endpoint endpoint, Instant now) {
        return jdbc.sql("""
                WITH finished AS (
                    SELECT max(kickoff_at) AS latest, count(*) AS games FROM lmuml.matches
                    WHERE season_id = :season AND kickoff_at <= :now
                      AND provider_status IN ('FT', 'AET', 'PEN')
                      AND (NOT :leagueOnly OR api_round ~ '^League Stage( - [0-9]+)?$')
                )
                SELECT EXISTS (
                    SELECT 1 FROM lmuml.api_football_snapshots CROSS JOIN finished
                    WHERE endpoint = :feed AND league_id = :league AND season = :year
                      AND captured_at >= latest + interval '3 hours'
                      AND CASE WHEN :leagueOnly THEN
                          captured_at > :now - interval '1 hour' OR
                          (SELECT coalesce(sum(played), 0) FROM lmuml.season_standings WHERE season_id = :season) >= games * 2
                      ELSE
                          -- Leaderboards have no match count. Recheck once on the following day.
                          :now < latest + interval '24 hours' OR captured_at >= latest + interval '24 hours'
                      END
                )
                """).param("feed", endpoint.path()).param("league", season.leagueId())
                .param("year", season.year()).param("season", season.id())
                .param("now", now.atOffset(ZoneOffset.UTC)).param("leagueOnly", endpoint == Endpoint.STANDINGS)
                .query(Boolean.class).single();
    }

    boolean dailyCatalogDue(Season season, Instant now) {
        return jdbc.sql("""
                SELECT NOT EXISTS (SELECT 1 FROM lmuml.api_football_snapshots
                    WHERE endpoint = 'fixtures' AND league_id = :league AND season = :season
                      AND captured_at >= :dayStart)
                """).param("league", season.leagueId()).param("season", season.year())
                .param("dayStart", now.atOffset(ZoneOffset.UTC).toLocalDate().atStartOfDay().atOffset(ZoneOffset.UTC))
                .query(Boolean.class).single();
    }

    boolean roundCalendarDue(Season season, Instant now) {
        var day = now.atOffset(ZoneOffset.UTC).toLocalDate();
        return jdbc.sql("""
                SELECT NOT EXISTS (SELECT 1 FROM lmuml.season_fixture_round_calendars
                    WHERE season_id = :season AND captured_at >= :dayStart)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                    WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                """).param("season", season.id()).param("dayStart", day.atStartOfDay().atOffset(ZoneOffset.UTC))
                .param("day", day).param("kind", RequestKind.ROUND_CALENDAR.name())
                .param("dailyMax", RequestKind.ROUND_CALENDAR.dailyMax()).query(Boolean.class).single();
    }

    boolean teamProfilesDue(Season season, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                SELECT (EXISTS (SELECT 1 FROM lmuml.matches WHERE season_id = :season)
                     OR EXISTS (SELECT 1 FROM lmuml.season_standings WHERE season_id = :season))
                   AND NOT EXISTS (SELECT 1 FROM lmuml.season_team_profiles
                       WHERE season_id = :season AND captured_at > :freshAfter)
                   AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                       WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                """).param("season", season.id()).param("freshAfter", at.minus(TEAM_PROFILE_FRESHNESS))
                .param("day", at.toLocalDate()).param("kind", RequestKind.TEAM_PROFILES.name())
                .param("dailyMax", RequestKind.TEAM_PROFILES.dailyMax())
                .query(Boolean.class).single();
    }

    Optional<Club> nextTeamPlayers(Season season, Instant now) {
        if (!season.playersAvailable()) return Optional.empty();
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                WITH relevant_matches AS (
                    SELECT home_team_id, away_team_id,
                        CASE WHEN provider_status = 'NS' THEN kickoff_at END AS upcoming,
                        CASE WHEN provider_status IN ('FT', 'AET', 'PEN')
                             THEN kickoff_at + interval '4 hours' END AS settlement
                    FROM lmuml.matches
                    WHERE season_id = :season AND kickoff_at BETWEEN :recentSince AND :upcomingUntil
                ), clubs AS (
                    SELECT participant.team_id, min(m.upcoming) AS upcoming, max(m.settlement) AS settlement
                    FROM relevant_matches m
                    CROSS JOIN LATERAL (VALUES (m.home_team_id), (m.away_team_id)) participant(team_id)
                    WHERE m.settlement <= :now OR m.upcoming > :now
                    GROUP BY participant.team_id
                )
                SELECT team.id, team.api_football_id FROM clubs
                JOIN lmuml.teams team ON team.id = clubs.team_id
                LEFT JOIN lmuml.season_team_players cached
                    ON cached.season_id = :season AND cached.team_id = team.id
                LEFT JOIN lmuml.season_team_player_sync_attempts attempted
                    ON attempted.season_id = :season AND attempted.team_id = team.id
                WHERE team.api_football_id IS NOT NULL
                    AND (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter
                         OR cached.captured_at < clubs.settlement)
                    AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                    AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                        WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                ORDER BY clubs.settlement DESC NULLS LAST, clubs.upcoming ASC NULLS LAST, team.api_football_id
                LIMIT 1
                """).param("season", season.id()).param("now", at)
                .param("recentSince", at.minusDays(2)).param("upcomingUntil", at.plusDays(7))
                .param("freshAfter", at.minus(TEAM_PLAYERS_FRESHNESS)).param("retryAfter", at.minus(TEAM_PLAYERS_RETRY))
                .param("day", at.toLocalDate()).param("kind", RequestKind.TEAM_PLAYERS.name())
                .param("dailyMax", RequestKind.TEAM_PLAYERS.dailyMax())
                .query((row, index) -> new Club(row.getObject("id", UUID.class), row.getLong("api_football_id")))
                .optional();
    }

    boolean claimTeamPlayers(UUID season, UUID team, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.season_team_player_sync_attempts AS stored (season_id, team_id, attempted_at)
                VALUES (:season, :team, :at)
                ON CONFLICT (season_id, team_id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.attempted_at <= :retryAfter
                """).param("season", season).param("team", team).param("at", at)
                .param("retryAfter", at.minus(TEAM_PLAYERS_RETRY)).update() == 1;
    }

    Optional<Club> nextTeamSquad(Season season, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                WITH participants AS (
                    SELECT participant.team_id, min(m.kickoff_at) FILTER (
                        WHERE m.kickoff_at >= :now AND m.provider_status = 'NS') AS next_kickoff
                    FROM lmuml.matches m
                    CROSS JOIN LATERAL (VALUES (m.home_team_id), (m.away_team_id)) participant(team_id)
                    WHERE m.season_id = :season
                    GROUP BY participant.team_id
                    UNION ALL
                    SELECT team_id, NULL FROM lmuml.season_standings WHERE season_id = :season
                )
                SELECT team.id, team.api_football_id FROM participants
                JOIN lmuml.teams team ON team.id = participants.team_id
                LEFT JOIN lmuml.football_team_squads cached ON cached.team_id = team.id
                LEFT JOIN lmuml.football_team_squad_sync_attempts tried ON tried.team_id = team.id
                WHERE team.api_football_id IS NOT NULL
                  AND (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                  AND (tried.attempted_at IS NULL OR tried.attempted_at <= :retryAfter)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                    WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                GROUP BY team.id, team.api_football_id
                ORDER BY min(participants.next_kickoff) NULLS LAST, team.api_football_id
                LIMIT 1
                """).param("season", season.id()).param("now", at)
                .param("freshAfter", at.minus(TEAM_SQUAD_FRESHNESS)).param("retryAfter", at.minus(TEAM_SQUAD_RETRY))
                .param("day", at.toLocalDate()).param("kind", RequestKind.TEAM_SQUADS.name())
                .param("dailyMax", RequestKind.TEAM_SQUADS.dailyMax())
                .query((row, index) -> new Club(row.getObject("id", UUID.class), row.getLong("api_football_id")))
                .optional();
    }

    boolean claimTeamSquad(UUID team, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.football_team_squad_sync_attempts AS stored (team_id, attempted_at)
                VALUES (:team, :at)
                ON CONFLICT (team_id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.attempted_at <= :retryAfter
                """).param("team", team).param("at", at).param("retryAfter", at.minus(TEAM_SQUAD_RETRY))
                .update() == 1;
    }

    boolean reserve(RequestKind kind, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.api_football_pro_usage AS stored (utc_day, kind, last_reserved_at, attempts)
                VALUES (:day, :kind, :at, 1)
                ON CONFLICT (utc_day, kind) DO UPDATE
                SET last_reserved_at = EXCLUDED.last_reserved_at, attempts = stored.attempts + 1
                WHERE stored.attempts < :max AND stored.last_reserved_at <= :previous
                """).param("day", at.toLocalDate()).param("kind", kind.name()).param("at", at)
                .param("max", kind.dailyMax).param("previous", at.minus(kind.interval))
                .update() == 1;
    }

    enum RequestKind {
        LEAGUES(3, Duration.ofMinutes(15)), FIXTURES(3, Duration.ofMinutes(15)),
        FIXTURE_DETAILS(900, Duration.ofSeconds(30)), STANDINGS(2, Duration.ofHours(1)),
        TOP_SCORERS(1, Duration.ZERO), TOP_ASSISTS(1, Duration.ZERO),
        TOP_YELLOW_CARDS(1, Duration.ZERO), TOP_RED_CARDS(1, Duration.ZERO),
        HEAD_TO_HEAD(36, Duration.ofSeconds(30)), TEAM_FORM(72, Duration.ofSeconds(30)),
        INJURIES(12, Duration.ofSeconds(30)), TEAM_RECENT_MATCHES(36, Duration.ofSeconds(30)),
        TEAM_LEAGUE_POSITIONS(36, Duration.ofSeconds(30)),
        TEAM_PROFILES(1, Duration.ZERO), TEAM_PLAYERS(72, Duration.ZERO),
        COACH_PROFILES(36, Duration.ofSeconds(30)), COACH_TROPHIES(36, Duration.ofSeconds(30)),
        PLAYER_CAREER_TEAMS(120, Duration.ofSeconds(30)), PLAYER_TRANSFERS(120, Duration.ofSeconds(30)),
        VENUES(12, Duration.ofSeconds(30)), PLAYER_PROFILES(60, Duration.ofSeconds(30)),
        PLAYER_TROPHIES(12, Duration.ofSeconds(30)), PLAYER_ABSENCES(12, Duration.ofSeconds(30)),
        ROUND_CALENDAR(1, Duration.ZERO), TEAM_SQUADS(36, Duration.ofSeconds(30)),
        FIXTURE_HALF_STATISTICS(36, Duration.ofSeconds(30)),
        PLAYER_STATISTICS_SEASONS(60, Duration.ofSeconds(30)),
        PLAYER_HISTORICAL_STATISTICS(120, Duration.ofSeconds(30)),
        MODEL_FORECASTS(36, Duration.ofSeconds(30));

        private final int dailyMax;
        private final Duration interval;

        RequestKind(int dailyMax, Duration interval) {
            this.dailyMax = dailyMax;
            this.interval = interval;
        }

        int dailyMax() { return dailyMax; }

        Duration interval() { return interval; }
    }

    record Season(UUID id, long leagueId, int year, boolean standingsAvailable,
                  boolean topScorersAvailable, boolean topAssistsAvailable, boolean topCardsAvailable,
                  boolean injuriesAvailable, boolean playersAvailable) {
        boolean hasPlayerLeaderboards() {
            return topScorersAvailable || topAssistsAvailable || topCardsAvailable;
        }

        boolean coversLeaderboard(Endpoint endpoint) {
            return switch (endpoint) {
                case TOP_SCORERS -> topScorersAvailable;
                case TOP_ASSISTS -> topAssistsAvailable;
                case TOP_YELLOW_CARDS, TOP_RED_CARDS -> topCardsAvailable;
                default -> false;
            };
        }
    }

    record Club(UUID id, long providerId) {}

    record FixtureReference(UUID id, long providerId) {}
}
