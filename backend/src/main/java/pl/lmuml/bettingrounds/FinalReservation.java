package pl.lmuml.bettingrounds;

/**
 * A missing or postponed final is still pending. Never infer a decision from ambiguous fixtures: only a cancelled final
 * listed next to its replacement is left out, the same way as in {@link FixtureGroups#withoutReplaced}.
 */
public final class FinalReservation {
    private FinalReservation() {}

    // Both published-round queries use g for the group and rm for its optional match.
    public static final String PENDING = """
            (g.group_key = 'final' AND rm.match_id IS NULL AND NOT EXISTS (
                SELECT 1 FROM lmuml.matches f
                WHERE f.season_id = g.season_id AND f.api_round = 'Final'
                  AND NOT (f.provider_status = 'CANC' AND EXISTS (
                      SELECT 1 FROM lmuml.matches replacement
                      WHERE replacement.season_id = f.season_id AND replacement.api_round = 'Final'
                        AND replacement.provider_status <> 'CANC'
                        AND (replacement.home_team_id, replacement.away_team_id)
                            IN ((f.home_team_id, f.away_team_id), (f.away_team_id, f.home_team_id))
                  ))
                HAVING count(*) = 1 AND bool_and(
                    f.provider_status IN ('CANC', 'AWD', 'WO', '1H', '2H', 'ET', 'P', 'LIVE', 'HT', 'BT', 'FT', 'AET', 'PEN')
                    OR (f.provider_status = 'NS' AND f.kickoff_at <= statement_timestamp())
                )
            ))
            """;
}
