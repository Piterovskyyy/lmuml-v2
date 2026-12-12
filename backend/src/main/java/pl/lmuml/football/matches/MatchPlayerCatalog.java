package pl.lmuml.football.matches;

final class MatchPlayerCatalog {
    // Demo catalogs can also contain numeric player IDs. Only imported catalogs use this season code.
    static final String PROVIDER_CATALOG = "season.code = concat('api-football-', competition.api_football_id, '-', season.start_year)";

    private MatchPlayerCatalog() {}
}
