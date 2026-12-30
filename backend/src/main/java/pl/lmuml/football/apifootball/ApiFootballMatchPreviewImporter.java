package pl.lmuml.football.apifootball;

import java.sql.Types;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pl.lmuml.football.apifootball.ApiFootballPlayerCatalogWriter.Identity;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.ModelForecast;
import pl.lmuml.football.matches.MatchPreview.Availability;
import pl.lmuml.football.matches.MatchPreview.Side;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballMatchPreviewImporter {
    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;
    private final JsonMapper json;
    private final ApiFootballMatchPreviewDecoder decoder;
    private final ApiFootballPlayerCatalogWriter players;

    ApiFootballMatchPreviewImporter(DataSource source, PlatformTransactionManager transactions, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        transaction = new TransactionTemplate(transactions);
        this.json = json;
        decoder = new ApiFootballMatchPreviewDecoder(json);
        players = new ApiFootballPlayerCatalogWriter(source);
    }

    void importForecast(UUID season, ModelForecast match, Instant capturedAt, ApiFootballPayload payload) {
        if (!capturedAt.isBefore(match.kickoffAt())) return;
        decoder.forecast(match.fixture(), match.home(), match.away(), payload)
                .ifPresent(percent -> jdbc.sql("""
                        INSERT INTO lmuml.match_model_forecasts AS stored (
                            match_id, home_team_id, away_team_id, kickoff_at, captured_at, home_percent, draw_percent, away_percent
                        )
                        SELECT m.id, m.home_team_id, m.away_team_id, m.kickoff_at, :capturedAt, :home, :draw, :away
                        FROM lmuml.matches m
                        JOIN lmuml.teams home ON home.id = m.home_team_id
                        JOIN lmuml.teams away ON away.id = m.away_team_id
                        WHERE m.season_id = :season AND m.api_football_id = :fixture
                          AND home.api_football_id = :homeProvider AND away.api_football_id = :awayProvider
                          AND m.provider_status = 'NS' AND m.kickoff_at = :kickoff
                          AND m.kickoff_at > GREATEST(:capturedAt, clock_timestamp())
                          AND EXISTS (
                              SELECT 1 FROM lmuml.betting_round_matches member
                              JOIN lmuml.betting_round_groups assigned
                                  ON (assigned.season_id, assigned.group_key) = (member.season_id, member.group_key)
                              JOIN lmuml.betting_rounds round ON round.id = assigned.betting_round_id
                              WHERE member.match_id = m.id AND round.published_at <= :capturedAt
                          )
                        FOR NO KEY UPDATE OF m
                        ON CONFLICT (match_id) DO UPDATE
                        SET home_team_id = EXCLUDED.home_team_id, away_team_id = EXCLUDED.away_team_id,
                            kickoff_at = EXCLUDED.kickoff_at, captured_at = EXCLUDED.captured_at,
                            home_percent = EXCLUDED.home_percent, draw_percent = EXCLUDED.draw_percent,
                            away_percent = EXCLUDED.away_percent
                        WHERE (stored.home_team_id, stored.away_team_id, stored.kickoff_at)
                            IS DISTINCT FROM (EXCLUDED.home_team_id, EXCLUDED.away_team_id, EXCLUDED.kickoff_at)
                          AND stored.captured_at < EXCLUDED.captured_at
                        """).param("season", season).param("fixture", match.fixture())
                        .param("homeProvider", match.home()).param("awayProvider", match.away())
                        .param("kickoff", match.kickoffAt().atOffset(ZoneOffset.UTC))
                        .param("capturedAt", capturedAt.atOffset(ZoneOffset.UTC))
                        .param("home", percent.home()).param("draw", percent.draw()).param("away", percent.away())
                        .update());
    }

    void importHeadToHead(long firstTeam, long secondTeam, Instant capturedAt, ApiFootballPayload payload) {
        var matches = decoder.headToHead(firstTeam, secondTeam, capturedAt, payload);
        jdbc.sql("""
                INSERT INTO lmuml.match_preview_head_to_head AS stored
                    (first_team_provider_id, second_team_provider_id, captured_at, items)
                VALUES (:first, :second, :at, CAST(:items AS jsonb))
                ON CONFLICT (first_team_provider_id, second_team_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, items = EXCLUDED.items
                WHERE stored.captured_at < EXCLUDED.captured_at
                  AND (EXCLUDED.items <> '[]'::jsonb OR stored.items = '[]'::jsonb)
                """).param("first", Math.min(firstTeam, secondTeam)).param("second", Math.max(firstTeam, secondTeam))
                .param("at", capturedAt.atOffset(ZoneOffset.UTC)).param("items", json.writeValueAsString(matches))
                .update();
    }

    void importTeamStatistics(UUID seasonId, long leagueId, int year, long teamId, Instant capturedAt,
                              ApiFootballPayload payload) {
        var form = decoder.teamForm(leagueId, year, teamId, capturedAt, payload);
        form.ifPresent(snapshot -> jdbc.sql("""
                INSERT INTO lmuml.match_preview_team_form AS stored
                    (season_id, team_provider_id, captured_at, recent_form, played, won, drawn, lost,
                     goals_for, goals_against, clean_sheets)
                SELECT s.id, :team, :at, :form, :played, :won, :drawn, :lost, :scored, :conceded, :cleanSheets
                FROM lmuml.seasons s
                JOIN lmuml.competitions c ON c.id = s.competition_id
                WHERE s.id = :season AND c.api_football_id = :league AND s.start_year = :year
                  AND EXISTS (
                      SELECT 1 FROM lmuml.matches m
                      JOIN lmuml.teams t ON t.id IN (m.home_team_id, m.away_team_id)
                      WHERE m.season_id = s.id AND t.api_football_id = :team
                  )
                ON CONFLICT (season_id, team_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, recent_form = EXCLUDED.recent_form,
                    played = EXCLUDED.played, won = EXCLUDED.won, drawn = EXCLUDED.drawn, lost = EXCLUDED.lost,
                    goals_for = EXCLUDED.goals_for, goals_against = EXCLUDED.goals_against,
                    clean_sheets = EXCLUDED.clean_sheets
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("season", seasonId).param("team", teamId)
                .param("league", leagueId).param("year", year).param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .param("form", snapshot.recentForm(), Types.VARCHAR).param("played", snapshot.played(), Types.INTEGER)
                .param("won", snapshot.won(), Types.INTEGER).param("drawn", snapshot.drawn(), Types.INTEGER)
                .param("lost", snapshot.lost(), Types.INTEGER).param("scored", snapshot.goalsFor(), Types.INTEGER)
                .param("conceded", snapshot.goalsAgainst(), Types.INTEGER)
                .param("cleanSheets", snapshot.cleanSheets(), Types.INTEGER).update());
    }

    void importRecentTeamMatches(UUID seasonId, long teamId, Instant capturedAt, ApiFootballPayload payload) {
        var matches = decoder.recentMatches(teamId, capturedAt, payload);
        if (matches.isEmpty()) return;

        jdbc.sql("""
                INSERT INTO lmuml.match_preview_team_recent_matches AS stored
                    (season_id, team_provider_id, captured_at, items)
                SELECT :season, :team, :at, CAST(:items AS jsonb)
                WHERE EXISTS (
                    SELECT 1 FROM lmuml.matches m
                    JOIN lmuml.teams t ON t.id IN (m.home_team_id, m.away_team_id)
                    WHERE m.season_id = :season AND t.api_football_id = :team
                )
                ON CONFLICT (season_id, team_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, items = EXCLUDED.items
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("season", seasonId).param("team", teamId)
                .param("at", capturedAt.atOffset(ZoneOffset.UTC)).param("items", json.writeValueAsString(matches))
                .update();
    }

    void importLeaguePosition(UUID seasonId, int year, long teamId, Instant capturedAt, ApiFootballPayload payload) {
        decoder.leaguePosition(teamId, year, payload).ifPresent(club -> jdbc.sql("""
                INSERT INTO lmuml.match_preview_team_league_positions AS stored
                    (season_id, team_provider_id, captured_at, league_name, position)
                SELECT :season, :team, :at, :league, :position
                WHERE EXISTS (
                    SELECT 1 FROM lmuml.matches m
                    JOIN lmuml.teams t ON t.id IN (m.home_team_id, m.away_team_id)
                    WHERE m.season_id = :season AND t.api_football_id = :team
                )
                ON CONFLICT (season_id, team_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, league_name = EXCLUDED.league_name,
                    position = EXCLUDED.position
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("season", seasonId).param("team", teamId)
                .param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .param("league", club.leagueName()).param("position", club.position())
                .update());
    }

    void importInjuries(List<Long> fixtureIds, Instant capturedAt, ApiFootballPayload payload) {
        var reports = decoder.injuries(fixtureIds, payload);
        transaction.executeWithoutResult(status -> {
            var matches = knownFixtures(fixtureIds);
            for (var report : reports) {
                var match = matches.get(report.fixtureId());
                match.items().add(new StoredAbsence(match.side(report.teamId()), report.playerId(), report.name(),
                        report.status(), report.reason()));
            }
            var identities = new ArrayList<Identity>();
            for (var match : matches.values()) {
                if (saveAbsences(match, capturedAt) > 0) {
                    match.items().forEach(item -> identities.add(new Identity(item.playerId(), item.playerName())));
                }
            }
            players.rememberPlayers(identities);
        });
    }

    private LinkedHashMap<Long, Fixture> knownFixtures(List<Long> fixtureIds) {
        var rows = jdbc.sql("""
                SELECT m.api_football_id, m.id, home.api_football_id, away.api_football_id
                FROM lmuml.matches m
                JOIN lmuml.teams home ON home.id = m.home_team_id
                JOIN lmuml.teams away ON away.id = m.away_team_id
                WHERE m.api_football_id IN (:ids) AND home.api_football_id IS NOT NULL AND away.api_football_id IS NOT NULL
                ORDER BY m.api_football_id
                FOR NO KEY UPDATE OF m
                """).param("ids", fixtureIds).query((row, index) -> new Fixture(row.getLong(1),
                row.getObject(2, UUID.class), row.getLong(3), row.getLong(4), new ArrayList<>())).list();
        if (rows.size() != fixtureIds.size()) throw new IllegalArgumentException("Expected known matches for injury reports.");
        var matches = new LinkedHashMap<Long, Fixture>();
        rows.forEach(row -> matches.put(row.providerId(), row));
        return matches;
    }

    private int saveAbsences(Fixture match, Instant capturedAt) {
        return jdbc.sql("""
                INSERT INTO lmuml.match_preview_absences AS stored
                    (match_id, home_team_provider_id, away_team_provider_id, captured_at, items)
                VALUES (:match, :home, :away, :at, CAST(:items AS jsonb))
                ON CONFLICT (match_id) DO UPDATE
                SET home_team_provider_id = EXCLUDED.home_team_provider_id,
                    away_team_provider_id = EXCLUDED.away_team_provider_id,
                    captured_at = EXCLUDED.captured_at, items = EXCLUDED.items
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("match", match.id()).param("home", match.home()).param("away", match.away())
                .param("at", capturedAt.atOffset(ZoneOffset.UTC)).param("items", json.writeValueAsString(match.items()))
                .update();
    }

    private record StoredAbsence(Side side, long playerId, String playerName, Availability status, String reason) {}

    private record Fixture(long providerId, UUID id, long home, long away, List<StoredAbsence> items) {
        Side side(long teamId) {
            if (home == teamId) return Side.HOME;
            if (away == teamId) return Side.AWAY;
            throw new IllegalArgumentException("Injury report does not match the catalog participants.");
        }
    }
}
