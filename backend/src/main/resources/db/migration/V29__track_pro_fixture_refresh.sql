ALTER TABLE lmuml.matches ADD COLUMN provider_observed_at TIMESTAMPTZ;

CREATE TABLE lmuml.season_fixture_refresh_times (
    season_id UUID PRIMARY KEY REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    captured_at TIMESTAMPTZ NOT NULL
);

CREATE OR REPLACE VIEW lmuml.fixture_snapshot_times AS
SELECT league_id, season, max(captured_at) AS captured_at
FROM (
    SELECT league_id, season, captured_at
    FROM lmuml.api_football_snapshots
    WHERE endpoint = 'fixtures'
    UNION ALL
    SELECT c.api_football_id, s.start_year, refresh.captured_at
    FROM lmuml.season_fixture_refresh_times refresh
    JOIN lmuml.seasons s ON s.id = refresh.season_id
    JOIN lmuml.competitions c ON c.id = s.competition_id
) revisions
GROUP BY league_id, season;

CREATE TABLE lmuml.api_football_pro_usage (
    utc_day DATE NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
                                      'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS')),
    last_reserved_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL CHECK (attempts > 0),
    PRIMARY KEY (utc_day, kind)
);

GRANT SELECT ON lmuml.active_season TO "${importer}";
GRANT SELECT, INSERT, UPDATE ON lmuml.season_fixture_refresh_times, lmuml.api_football_pro_usage TO "${importer}";
