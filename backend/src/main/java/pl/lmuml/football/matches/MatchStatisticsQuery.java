package pl.lmuml.football.matches;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import pl.lmuml.football.matches.MatchStatisticsResponse.Period;
import pl.lmuml.football.matches.MatchStatisticsResponse.PeriodStatistics;
import pl.lmuml.football.matches.MatchStatisticsResponse.TeamStatistics;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class MatchStatisticsQuery {

    private static final String SELECT_COMPARISON = """
            WITH snapshots AS (
                SELECT 'FULL_MATCH' AS period, match_id, side, team_id, captured_at, shots_total, shots_on_target,
                    possession_percent, corners, fouls, saves
                FROM lmuml.match_statistics WHERE match_id = :matchId
                UNION ALL
                SELECT period, match_id, side, team_id, captured_at, shots_total, shots_on_target,
                    possession_percent, corners, fouls, saves
                FROM lmuml.match_half_statistics WHERE match_id = :matchId
            )
            SELECT home.period, home.captured_at,
                home.shots_total AS home_shots_total, away.shots_total AS away_shots_total,
                home.shots_on_target AS home_shots_on_target, away.shots_on_target AS away_shots_on_target,
                home.possession_percent AS home_possession_percent, away.possession_percent AS away_possession_percent,
                home.corners AS home_corners, away.corners AS away_corners,
                home.fouls AS home_fouls, away.fouls AS away_fouls,
                home.saves AS home_saves, away.saves AS away_saves
            FROM lmuml.matches m
            JOIN snapshots home
                ON home.match_id = m.id AND home.side = 'HOME' AND home.team_id = m.home_team_id
            JOIN snapshots away
                ON away.match_id = m.id AND away.side = 'AWAY' AND away.team_id = m.away_team_id
                AND away.period = home.period AND away.captured_at = home.captured_at
            WHERE m.id = :matchId
            """;

    private final JdbcClient jdbc;

    MatchStatisticsQuery(DataSource dataSource) {
        jdbc = JdbcClient.create(dataSource);
    }

    Optional<MatchStatisticsResponse> find(UUID matchId) {
        var snapshots = jdbc.sql(SELECT_COMPARISON).param("matchId", matchId)
                .query((row, index) -> new PeriodStatistics(Period.valueOf(row.getString("period")),
                        row.getObject("captured_at", OffsetDateTime.class).toInstant(),
                        readTeam(row, "home_"), readTeam(row, "away_")))
                .list();
        return snapshots.stream()
                .filter(row -> row.period() == Period.FULL_MATCH)
                .findFirst()
                .map(fullMatch -> new MatchStatisticsResponse(matchId, fullMatch.capturedAt(),
                        fullMatch.home(), fullMatch.away(), snapshots.stream()
                                .filter(row -> row.period() != Period.FULL_MATCH)
                                .sorted(Comparator.comparing(PeriodStatistics::period))
                                .toList()));
    }

    // Keep 120-minute totals out of per-match averages and 90-minute shot conversion.
    Optional<List<MatchStatisticsResponse>> findSeasonTotals(String seasonCode) {
        return jdbc.sql("""
                SELECT m.id, home.captured_at,
                    home.shots_total AS home_shots_total, away.shots_total AS away_shots_total,
                    home.shots_on_target AS home_shots_on_target, away.shots_on_target AS away_shots_on_target,
                    home.possession_percent AS home_possession_percent, away.possession_percent AS away_possession_percent,
                    home.corners AS home_corners, away.corners AS away_corners,
                    home.fouls AS home_fouls, away.fouls AS away_fouls,
                    home.saves AS home_saves, away.saves AS away_saves
                FROM lmuml.seasons season
                LEFT JOIN (
                    lmuml.matches m
                    JOIN lmuml.match_statistics home
                      ON home.match_id = m.id AND home.side = 'HOME' AND home.team_id = m.home_team_id
                    JOIN lmuml.match_statistics away
                      ON away.match_id = m.id AND away.side = 'AWAY' AND away.team_id = m.away_team_id
                      AND away.captured_at = home.captured_at
                ) ON m.season_id = season.id AND m.provider_status = 'FT'
                WHERE season.code = :seasonCode
                ORDER BY m.kickoff_at, m.id
                """).param("seasonCode", seasonCode).query(result -> {
                    if (!result.next()) return Optional.empty();
                    var matches = new ArrayList<MatchStatisticsResponse>();
                    do {
                        var id = result.getObject("id", UUID.class);
                        if (id != null) {
                            matches.add(new MatchStatisticsResponse(id,
                                    result.getObject("captured_at", OffsetDateTime.class).toInstant(),
                                    readTeam(result, "home_"), readTeam(result, "away_"), List.of()));
                        }
                    } while (result.next());
                    return Optional.of(List.copyOf(matches));
                });
    }

    private static TeamStatistics readTeam(ResultSet row, String prefix) throws SQLException {
        return new TeamStatistics(row.getObject(prefix + "shots_total", Integer.class),
                row.getObject(prefix + "shots_on_target", Integer.class),
                row.getBigDecimal(prefix + "possession_percent"),
                row.getObject(prefix + "corners", Integer.class), row.getObject(prefix + "fouls", Integer.class),
                row.getObject(prefix + "saves", Integer.class));
    }
}
