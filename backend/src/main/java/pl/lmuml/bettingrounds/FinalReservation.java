package pl.lmuml.bettingrounds;

/**
 * A missing or postponed final is still pending. Never infer a decision from ambiguous fixtures: a final is left out only
 * next to a better entry, in the same order as in {@link FixtureGroups.Fixture#standing()}.
 */
public final class FinalReservation {
    private FinalReservation() {}

    // Both published-round queries use g for the group and rm for its optional match.
    public static final String PENDING = """
            (g.group_key = 'final' AND rm.match_id IS NULL AND NOT EXISTS (
                SELECT 1 FROM (
                    SELECT entry.*, rank() OVER (ORDER BY
                        COALESCE(entry.provider_observed_at >= %s, TRUE) DESC,
                        entry.provider_status IN ('CANC', 'PST', 'ABD')) AS standing
                    FROM lmuml.matches entry
                    WHERE entry.season_id = g.season_id AND entry.api_round = 'Final'
                ) f
                WHERE f.standing = 1
                HAVING count(*) = 1 AND bool_and(
                    f.provider_status IN ('CANC', 'AWD', 'WO', '1H', '2H', 'ET', 'P', 'LIVE', 'HT', 'BT', 'FT', 'AET', 'PEN')
                    OR (f.provider_status = 'NS' AND f.kickoff_at <= statement_timestamp())
                )
            ))
            """.formatted(FullImport.capturedAt("g.season_id"));
}
