package pl.lmuml.bettingrounds;

/** A missing or postponed final is still pending. Never infer a decision from ambiguous fixtures. */
public final class FinalReservation {
    private FinalReservation() {}

    // Both published-round queries use g for the group and rm for its optional match.
    public static final String PENDING = """
            (g.group_key = 'final' AND rm.match_id IS NULL AND NOT EXISTS (
                SELECT 1 FROM lmuml.matches f
                WHERE f.season_id = g.season_id AND f.api_round = 'Final'
                HAVING count(*) = 1 AND bool_and(
                    f.provider_status IN ('CANC', 'AWD', 'WO', '1H', '2H', 'ET', 'P', 'LIVE', 'HT', 'BT', 'FT', 'AET', 'PEN')
                    OR (f.provider_status = 'NS' AND f.kickoff_at <= statement_timestamp())
                )
            ))
            """;
}
