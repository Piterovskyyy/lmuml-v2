package pl.lmuml.bettingrounds;

/**
 * A full schedule import gives one time to all its matches. A refresh of results gives a later time to at most twenty of
 * them. So the most common time in a season is the time of its last full import.
 */
final class FullImport {

    private FullImport() {}

    /** Null when no match of the season has a time. */
    static String capturedAt(String seasonId) {
        return """
                (SELECT mode() WITHIN GROUP (ORDER BY imported.provider_observed_at DESC)
                 FROM lmuml.matches imported WHERE imported.season_id = %s)
                """.formatted(seasonId);
    }
}
