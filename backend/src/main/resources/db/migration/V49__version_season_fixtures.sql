ALTER TABLE lmuml.season_fixture_refresh_times
    ADD COLUMN revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0);

-- Existing full snapshots and partial refreshes start at revision zero.
CREATE OR REPLACE VIEW lmuml.fixture_snapshot_times AS
SELECT league_id, season, max(captured_at) AS captured_at, max(revision) AS fixtures_revision
FROM (
    SELECT league_id, season, captured_at, 0::bigint AS revision
    FROM lmuml.api_football_snapshots
    WHERE endpoint = 'fixtures'
    UNION ALL
    SELECT c.api_football_id, s.start_year, refresh.captured_at, refresh.revision
    FROM lmuml.season_fixture_refresh_times refresh
    JOIN lmuml.seasons s ON s.id = refresh.season_id
    JOIN lmuml.competitions c ON c.id = s.competition_id
) revisions
GROUP BY league_id, season;
