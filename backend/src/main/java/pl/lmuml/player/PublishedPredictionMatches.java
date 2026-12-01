package pl.lmuml.player;

import java.sql.Types;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.SqlArrayValue;

final class PublishedPredictionMatches {

    static final String CTE = """
            WITH published_matches AS (
                SELECT m.id, m.kickoff_at, m.provider_status, m.fulltime_home, m.fulltime_away,
                       m.home_team_id, m.away_team_id,
                       m.home_goals AS live_home, m.away_goals AS live_away,
                       m.kickoff_at <= CURRENT_TIMESTAMP AS started,
                       (m.provider_status = ANY(CAST(:settledStatuses AS text[]))
                           AND m.fulltime_home IS NOT NULL AND m.fulltime_away IS NOT NULL) AS has_regulation_result,
                       r.id AS round_id, r.number AS round_number, r.name AS round_name
                FROM lmuml.betting_rounds r
                JOIN lmuml.betting_round_groups g ON g.betting_round_id = r.id AND g.season_id = r.season_id
                JOIN lmuml.betting_round_matches rm ON rm.group_key = g.group_key AND rm.season_id = g.season_id
                JOIN lmuml.matches m ON m.id = rm.match_id
                WHERE r.season_id = :seasonId AND r.published_at IS NOT NULL
                  AND (CAST(:roundId AS uuid) IS NULL OR r.id = :roundId)
            )
            """;

    static JdbcClient.StatementSpec inSeason(JdbcClient jdbc, UUID seasonId, UUID roundId, String query) {
        return jdbc.sql(CTE + query)
                .param("seasonId", seasonId)
                .param("roundId", roundId, Types.OTHER)
                .param("settledStatuses", new SqlArrayValue("text",
                        PredictionScoring.SETTLED_STATUS_CODES.toArray(String[]::new)));
    }

    static final String ROUND_REVEAL_CTES = """
            WITH selected_round AS (
                SELECT id FROM lmuml.betting_rounds WHERE id = :roundId AND published_at IS NOT NULL
            ), checked_at AS MATERIALIZED (
                SELECT statement_timestamp() AS server_now
            ), round_matches AS (
                SELECT m.id AS match_id, m.kickoff_at, m.provider_status, m.fulltime_home, m.fulltime_away,
                       m.home_team_id, m.away_team_id,
                       m.home_goals AS live_home, m.away_goals AS live_away
                FROM selected_round r
                JOIN lmuml.betting_round_groups g ON g.betting_round_id = r.id
                JOIN lmuml.betting_round_matches rm ON rm.season_id = g.season_id AND rm.group_key = g.group_key
                JOIN lmuml.matches m ON m.id = rm.match_id
            ), revealed_matches AS (
                SELECT m.*
                FROM round_matches m CROSS JOIN checked_at
                WHERE m.kickoff_at <= checked_at.server_now
                  AND m.provider_status IN ('NS', '1H', '2H', 'ET', 'P', 'LIVE', 'HT', 'BT', 'SUSP', 'INT',
                                            'FT', 'AET', 'PEN', 'ABD', 'AWD', 'WO')
            )
            """;

    private PublishedPredictionMatches() {}
}
