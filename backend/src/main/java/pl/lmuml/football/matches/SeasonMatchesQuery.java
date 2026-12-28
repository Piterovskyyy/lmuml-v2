package pl.lmuml.football.matches;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import pl.lmuml.football.matches.SeasonBettingRoundsResponse.BettingRound;
import pl.lmuml.football.matches.SeasonBettingRoundsResponse.ModelForecast;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.matches.SeasonMatchesResponse.*;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class SeasonMatchesQuery {

    private static final TypeReference<List<RecentTeamMatch>> RECENT_TEAM_MATCHES = new TypeReference<>() {};

    private static final String SEASON_COLUMNS = """
            s.id AS season_id, s.code AS season_code, s.name AS season_name, s.start_year,
                c.id AS competition_id, c.code AS competition_code, c.name AS competition_name,
                c.logo_url AS competition_logo_url""";

    private static final String MATCH_COLUMNS = """
            m.id AS match_id, m.api_round, m.kickoff_at, m.provider_status, m.predictions_locked,
                m.elapsed_minutes, m.extra_minutes, m.home_winner, m.away_winner,
                m.home_goals, m.away_goals, m.halftime_home, m.halftime_away,
                m.fulltime_home, m.fulltime_away, m.extratime_home, m.extratime_away,
                m.penalty_home, m.penalty_away,
                m.previous_fulltime_home, m.previous_fulltime_away, m.score_corrected_at,
                h.id AS home_team_id, h.name AS home_team_name, h.logo_url AS home_team_logo_url,
                a.id AS away_team_id, a.name AS away_team_name, a.logo_url AS away_team_logo_url""";

    private static final String TEAM_JOINS = """
            LEFT JOIN lmuml.teams h ON h.id = m.home_team_id
            LEFT JOIN lmuml.teams a ON a.id = m.away_team_id""";

    private static final String SELECT_SEASON_MATCHES = """
            SELECT %s, snapshot.captured_at AS fixtures_captured_at, snapshot.fixtures_revision, %s
            FROM lmuml.seasons s
            JOIN lmuml.competitions c ON c.id = s.competition_id
            LEFT JOIN lmuml.fixture_snapshot_times snapshot
                ON snapshot.league_id = c.api_football_id AND snapshot.season = s.start_year
            LEFT JOIN lmuml.matches m ON m.season_id = s.id
            %s
            WHERE s.code = :seasonCode
            ORDER BY m.kickoff_at ASC NULLS LAST, m.id ASC
            """.formatted(SEASON_COLUMNS, MATCH_COLUMNS, TEAM_JOINS);

    private static final String UPCOMING_PREVIEW = "m.provider_status = 'NS' AND m.kickoff_at > statement_timestamp()";

    private static final String RECENT_MATCHES_JOINS = """
            LEFT JOIN lmuml.match_preview_team_recent_matches home_recent
              ON home_recent.season_id = m.season_id AND home_recent.team_provider_id = h.api_football_id
             AND home_recent.captured_at <= m.kickoff_at AND (%1$s)
            LEFT JOIN lmuml.match_preview_team_recent_matches away_recent
              ON away_recent.season_id = m.season_id AND away_recent.team_provider_id = a.api_football_id
             AND away_recent.captured_at <= m.kickoff_at AND (%1$s)
            """.formatted(UPCOMING_PREVIEW);

    // A league table changes every few days. An older place would mislead more than a missing one.
    private static final String LEAGUE_POSITION_JOINS = """
            LEFT JOIN lmuml.match_preview_team_league_positions home_league
              ON home_league.season_id = m.season_id AND home_league.team_provider_id = h.api_football_id
             AND home_league.captured_at BETWEEN statement_timestamp() - interval '3 days' AND m.kickoff_at AND (%1$s)
            LEFT JOIN lmuml.match_preview_team_league_positions away_league
              ON away_league.season_id = m.season_id AND away_league.team_provider_id = a.api_football_id
             AND away_league.captured_at BETWEEN statement_timestamp() - interval '3 days' AND m.kickoff_at AND (%1$s)
            """.formatted(UPCOMING_PREVIEW);

    // Matches the conditions of MatchLineupsQuery, so the card never announces lineups the details cannot show.
    private static final String LINEUPS_AVAILABLE = """
            (%s) AND EXISTS (
                SELECT 1 FROM lmuml.match_lineups home_lineup
                JOIN lmuml.match_lineups away_lineup
                  ON away_lineup.match_id = home_lineup.match_id AND away_lineup.side = 'AWAY'
                 AND away_lineup.team_id = m.away_team_id AND away_lineup.captured_at = home_lineup.captured_at
                WHERE home_lineup.match_id = m.id AND home_lineup.side = 'HOME'
                  AND home_lineup.team_id = m.home_team_id
                  AND (SELECT count(DISTINCT player.side) FROM lmuml.match_lineup_players player
                       WHERE player.match_id = m.id AND player.starter) = 2
            )""".formatted(UPCOMING_PREVIEW);

    private static final String SELECT_PUBLISHED_ROUNDS = """
            SELECT %s, snapshot.captured_at AS fixtures_captured_at, snapshot.fixtures_revision,
                br.id AS round_id, br.number AS round_number, br.name AS round_name, br.published_at,
                %s AS pending_final_group, %s,
                home_form.recent_form AS home_form, away_form.recent_form AS away_form,
                CAST(home_recent.items AS text) AS home_recent_matches,
                CAST(away_recent.items AS text) AS away_recent_matches,
                home_league.league_name AS home_league_name, home_league.position AS home_league_position,
                away_league.league_name AS away_league_name, away_league.position AS away_league_position,
                %s AS lineups_available,
                availability.home_missing, availability.home_questionable,
                availability.away_missing, availability.away_questionable,
                forecast.captured_at AS forecast_captured_at,
                forecast.home_percent, forecast.draw_percent, forecast.away_percent
            FROM lmuml.seasons s
            JOIN lmuml.competitions c ON c.id = s.competition_id
            LEFT JOIN lmuml.fixture_snapshot_times snapshot
                ON snapshot.league_id = c.api_football_id AND snapshot.season = s.start_year
            LEFT JOIN lmuml.betting_rounds br ON br.season_id = s.id AND br.published_at IS NOT NULL
            LEFT JOIN lmuml.betting_round_groups g ON g.season_id = s.id AND g.betting_round_id = br.id
            LEFT JOIN lmuml.betting_round_matches rm ON rm.season_id = g.season_id AND rm.group_key = g.group_key
            LEFT JOIN lmuml.matches m ON m.season_id = rm.season_id AND m.id = rm.match_id
            %s
            %s
            %s
            %s
            LEFT JOIN lmuml.match_model_forecasts forecast
                ON forecast.match_id = m.id AND forecast.kickoff_at = m.kickoff_at
               AND forecast.home_team_id = m.home_team_id AND forecast.away_team_id = m.away_team_id
               AND m.kickoff_at <= statement_timestamp()
            LEFT JOIN LATERAL (
                SELECT
                    (count(*) FILTER (WHERE item->>'side' = 'HOME' AND item->>'status' = 'MISSING'))::int AS home_missing,
                    (count(*) FILTER (WHERE item->>'side' = 'HOME' AND item->>'status' = 'QUESTIONABLE'))::int AS home_questionable,
                    (count(*) FILTER (WHERE item->>'side' = 'AWAY' AND item->>'status' = 'MISSING'))::int AS away_missing,
                    (count(*) FILTER (WHERE item->>'side' = 'AWAY' AND item->>'status' = 'QUESTIONABLE'))::int AS away_questionable
                FROM jsonb_array_elements(absences.items) AS items(item)
                WHERE absences.match_id IS NOT NULL
            ) availability ON absences.match_id IS NOT NULL
            WHERE s.code = :seasonCode
            ORDER BY br.number DESC, m.kickoff_at ASC NULLS LAST, m.id ASC
            """.formatted(SEASON_COLUMNS, pl.lmuml.bettingrounds.FinalReservation.PENDING, MATCH_COLUMNS,
                    LINEUPS_AVAILABLE, TEAM_JOINS, MatchPreviewQuery.CONTEXT_JOINS.formatted(UPCOMING_PREVIEW),
                    RECENT_MATCHES_JOINS, LEAGUE_POSITION_JOINS);

    private static final String SELECT_STANDINGS = """
            SELECT st.position, st.played, st.won, st.drawn, st.lost, st.goals_for, st.goals_against,
                st.goal_difference, st.points, st.form, st.captured_at, t.id AS team_id, t.name, t.logo_url
            FROM lmuml.season_standings st
            JOIN lmuml.teams t ON t.id = st.team_id
            WHERE st.season_id = :seasonId
            ORDER BY st.position
            """;

    private static final String SELECT_CATALOG_REVISIONS = """
            SELECT s.id, s.code, snapshot.captured_at AS fixtures_captured_at, snapshot.fixtures_revision,
                   (SELECT st.captured_at FROM lmuml.season_standings st
                    WHERE st.season_id = s.id ORDER BY st.position LIMIT 1) AS standings_captured_at
            FROM lmuml.seasons s
            JOIN lmuml.competitions c ON c.id = s.competition_id
            LEFT JOIN lmuml.fixture_snapshot_times snapshot
                ON snapshot.league_id = c.api_football_id AND snapshot.season = s.start_year
            WHERE s.code IN (:seasonCodes)
            """;

    private final JdbcClient jdbc;
    private final TransactionTemplate readTransaction;
    private final JsonMapper json;

    SeasonMatchesQuery(DataSource dataSource, PlatformTransactionManager transactions, JsonMapper json) {
        jdbc = JdbcClient.create(dataSource);
        readTransaction = new TransactionTemplate(transactions);
        readTransaction.setReadOnly(true);
        readTransaction.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        this.json = json;
    }

    Optional<SeasonMatchesResponse> findBySeasonCode(String seasonCode) {
        // Read the catalog and standings from the same PostgreSQL snapshot.
        return readTransaction.execute(status -> jdbc.sql(SELECT_SEASON_MATCHES)
                .param("seasonCode", seasonCode)
                .query(this::readCatalog)
                .map(season -> new SeasonMatchesResponse(season.season(), season.competition(), season.matches(),
                        season.fixturesCapturedAt(), season.fixturesRevision(), readStandings(season.season().id()))));
    }

    Optional<CatalogRevision> findCatalogRevision(String seasonCode) {
        return catalogRevisionsQuery(List.of(seasonCode))
                .query((row, index) -> readCatalogRevision(row))
                .optional();
    }

    Map<String, CatalogRevision> findCatalogRevisions(List<String> seasonCodes) {
        return catalogRevisionsQuery(seasonCodes).query(rows -> {
            var revisions = new HashMap<String, CatalogRevision>();
            while (rows.next()) {
                revisions.put(rows.getString("code"), readCatalogRevision(rows));
            }
            return revisions;
        });
    }

    private JdbcClient.StatementSpec catalogRevisionsQuery(List<String> seasonCodes) {
        return jdbc.sql(SELECT_CATALOG_REVISIONS).param("seasonCodes", seasonCodes);
    }

    private static CatalogRevision readCatalogRevision(ResultSet row) throws SQLException {
        return new CatalogRevision(row.getObject("id", UUID.class),
                optionalInstant(row, "fixtures_captured_at"), row.getLong("fixtures_revision"),
                optionalInstant(row, "standings_captured_at"));
    }

    private static Instant optionalInstant(ResultSet row, String column) throws SQLException {
        var timestamp = row.getObject(column, OffsetDateTime.class);
        return timestamp == null ? null : timestamp.toInstant();
    }

    Optional<SeasonBettingRoundsResponse> findBettingRoundsBySeasonCode(String seasonCode) {
        return jdbc.sql(SELECT_PUBLISHED_ROUNDS).param("seasonCode", seasonCode).query(this::readPublishedRounds);
    }

    private Optional<SeasonCatalog> readCatalog(ResultSet rows) throws SQLException {
        if (!rows.next()) {
            return Optional.empty();
        }
        var season = readSeason(rows);
        var competition = readCompetition(rows);
        Instant capturedAt = optionalInstant(rows, "fixtures_captured_at");
        long revision = rows.getLong("fixtures_revision");
        var matches = new ArrayList<MatchItem>();
        do {
            // An existing season without matches still produces one LEFT JOIN row.
            if (rows.getObject("match_id", UUID.class) != null) {
                matches.add(readMatch(rows));
            }
        } while (rows.next());
        return Optional.of(new SeasonCatalog(season, competition, matches, capturedAt, revision));
    }

    private Optional<SeasonBettingRoundsResponse> readPublishedRounds(ResultSet rows) throws SQLException {
        if (!rows.next()) {
            return Optional.empty();
        }
        var season = readSeason(rows);
        var competition = readCompetition(rows);
        Instant capturedAt = optionalInstant(rows, "fixtures_captured_at");
        long revision = rows.getLong("fixtures_revision");
        var rounds = new ArrayList<BettingRound>();
        boolean hasRow = true;
        while (hasRow) {
            var id = rows.getObject("round_id", UUID.class);
            if (id == null) {
                break; // An existing season can have no published rounds.
            }
            var number = rows.getInt("round_number");
            var name = rows.getString("round_name");
            var publishedAt = rows.getObject("published_at", OffsetDateTime.class).toInstant();
            var matches = new ArrayList<MatchItem>();
            var previewSummaries = new ArrayList<MatchPreviewSummary>();
            var modelForecasts = new ArrayList<ModelForecast>();
            boolean awaitingFinal = false;
            do {
                if (rows.getObject("match_id", UUID.class) != null) {
                    var match = readMatch(rows);
                    matches.add(match);
                    var preview = new MatchPreviewSummary(match.id(), rows.getBoolean("lineups_available"),
                            readPreviewTeam(rows, "home", match.kickoffAt()),
                            readPreviewTeam(rows, "away", match.kickoffAt()));
                    if (preview.hasSummaryData()) previewSummaries.add(preview);
                    readModelForecast(rows, match).ifPresent(modelForecasts::add);
                }
                awaitingFinal |= rows.getBoolean("pending_final_group");
            } while ((hasRow = rows.next()) && id.equals(rows.getObject("round_id", UUID.class)));
            rounds.add(new BettingRound(id, number, name, publishedAt, awaitingFinal, matches, previewSummaries,
                    modelForecasts));
        }
        return Optional.of(new SeasonBettingRoundsResponse(season, competition, rounds, capturedAt, revision));
    }

    private static Optional<ModelForecast> readModelForecast(ResultSet row, MatchItem match) throws SQLException {
        Instant capturedAt = optionalInstant(row, "forecast_captured_at");
        if (capturedAt == null) return Optional.empty();
        return switch (match.status().state()) {
            case SCHEDULED, LIVE, BREAK, SUSPENDED, FINISHED, ABANDONED, AWARDED ->
                    Optional.of(new ModelForecast(match.id(), capturedAt, row.getInt("home_percent"),
                            row.getInt("draw_percent"), row.getInt("away_percent")));
            default -> Optional.empty();
        };
    }

    private MatchPreviewSummary.Team readPreviewTeam(ResultSet row, String side, Instant kickoffAt) throws SQLException {
        return new MatchPreviewSummary.Team(row.getString(side + "_form"), readLeaguePosition(row, side),
                row.getObject(side + "_missing", Integer.class),
                row.getObject(side + "_questionable", Integer.class),
                readRecentTeamMatches(row.getString(side + "_recent_matches"), kickoffAt));
    }

    private static MatchPreviewSummary.LeaguePosition readLeaguePosition(ResultSet row, String side) throws SQLException {
        var position = row.getObject(side + "_league_position", Integer.class);
        return position == null ? null
                : new MatchPreviewSummary.LeaguePosition(row.getString(side + "_league_name"), position);
    }

    private List<RecentTeamMatch> readRecentTeamMatches(String items, Instant kickoffAt) {
        if (items == null || kickoffAt == null) return List.of();
        return json.readValue(items, RECENT_TEAM_MATCHES).stream()
                .filter(item -> item.kickoffAt().isBefore(kickoffAt)).toList();
    }

    private Season readSeason(ResultSet row) throws SQLException {
        return new Season(row.getObject("season_id", UUID.class), row.getString("season_code"),
                row.getString("season_name"), row.getInt("start_year"));
    }

    private Competition readCompetition(ResultSet row) throws SQLException {
        return new Competition(row.getObject("competition_id", UUID.class), row.getString("competition_code"),
                row.getString("competition_name"), row.getString("competition_logo_url"));
    }

    private Standings readStandings(UUID seasonId) {
        Optional<Standings> standings = jdbc.sql(SELECT_STANDINGS).param("seasonId", seasonId).query(rows -> {
            if (!rows.next()) {
                return Optional.empty();
            }
            var capturedAt = rows.getObject("captured_at", OffsetDateTime.class).toInstant();
            var entries = new ArrayList<StandingRow>();
            do {
                var team = new Team(rows.getObject("team_id", UUID.class), rows.getString("name"),
                        rows.getString("logo_url"));
                entries.add(new StandingRow(rows.getInt("position"), team, rows.getInt("played"),
                        rows.getInt("won"), rows.getInt("drawn"), rows.getInt("lost"),
                        rows.getInt("goals_for"), rows.getInt("goals_against"),
                        rows.getInt("goal_difference"), rows.getInt("points"), rows.getString("form")));
            } while (rows.next());
            return Optional.of(new Standings(capturedAt, entries));
        });
        return standings.orElse(null);
    }

    private MatchItem readMatch(ResultSet row) throws SQLException {
        OffsetDateTime kickoff = row.getObject("kickoff_at", OffsetDateTime.class);
        var correctedAt = row.getObject("score_corrected_at", OffsetDateTime.class);
        var correction = correctedAt == null ? null : new ScoreCorrection(
                score(row, "previous_fulltime_home", "previous_fulltime_away"), correctedAt.toInstant());
        return new MatchItem(row.getObject("match_id", UUID.class), row.getString("api_round"),
                kickoff == null ? null : kickoff.toInstant(),
                MatchStatus.fromApiFootball(row.getString("provider_status"),
                        row.getObject("elapsed_minutes", Integer.class), row.getObject("extra_minutes", Integer.class)),
                new Team(row.getObject("home_team_id", UUID.class), row.getString("home_team_name"), row.getString("home_team_logo_url")),
                new Team(row.getObject("away_team_id", UUID.class), row.getString("away_team_name"), row.getString("away_team_logo_url")),
                new Scores(score(row, "home_goals", "away_goals"), score(row, "halftime_home", "halftime_away"),
                        score(row, "fulltime_home", "fulltime_away"), score(row, "extratime_home", "extratime_away"),
                        score(row, "penalty_home", "penalty_away")),
                row.getObject("home_winner", Boolean.class), row.getObject("away_winner", Boolean.class),
                row.getBoolean("predictions_locked"), correction);
    }

    private Score score(ResultSet row, String homeColumn, String awayColumn) throws SQLException {
        return new Score(row.getObject(homeColumn, Integer.class), row.getObject(awayColumn, Integer.class));
    }

    private record SeasonCatalog(Season season, Competition competition, List<MatchItem> matches,
            Instant fixturesCapturedAt, long fixturesRevision) {}

    // The standings importer replaces all rows together, with a single capture time.
    record CatalogRevision(UUID seasonId, Instant fixturesCapturedAt, long fixturesRevision, Instant standingsCapturedAt) {}
}
