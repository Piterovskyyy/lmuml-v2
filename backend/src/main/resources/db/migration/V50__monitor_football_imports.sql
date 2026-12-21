ALTER TABLE lmuml.manual_season_sync_requests
    DROP CONSTRAINT manual_season_sync_requests_kind_check,
    ADD CONSTRAINT manual_season_sync_requests_kind_check CHECK (kind IN ('RESULTS', 'STANDINGS', 'DETAILS'));

-- Only allowlisted request metadata. No payloads, headers, query strings or credentials.
CREATE TABLE lmuml.football_request_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    observed_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
    source TEXT NOT NULL CHECK (source IN ('PRO', 'MANUAL')),
    endpoint TEXT NOT NULL CHECK (endpoint ~ '^[a-z_/]{1,60}$'),
    outcome TEXT NOT NULL CHECK (outcome IN ('OK', 'HTTP_ERROR', 'TRANSPORT_ERROR', 'INVALID_RESPONSE', 'API_ERROR', 'IMPORT_ERROR')),
    http_status INTEGER,
    retry BOOLEAN NOT NULL DEFAULT FALSE,
    daily_limit INTEGER CHECK (daily_limit > 0),
    daily_remaining INTEGER CHECK (daily_remaining BETWEEN 0 AND daily_limit)
);
CREATE INDEX football_request_log_time ON lmuml.football_request_log (observed_at DESC);
GRANT SELECT, INSERT, DELETE ON lmuml.football_request_log TO "${importer}";
GRANT SELECT ON lmuml.football_request_log TO "${runtime}";

CREATE VIEW lmuml.football_reservations_today AS
    SELECT kind, attempts FROM lmuml.api_football_pro_usage
    WHERE utc_day = (statement_timestamp() AT TIME ZONE 'UTC')::date;
GRANT SELECT ON lmuml.football_reservations_today TO "${runtime}";

CREATE TABLE lmuml.fixture_backfill_attempts (
    match_id UUID PRIMARY KEY REFERENCES lmuml.matches (id) ON DELETE CASCADE,
    attempted_at TIMESTAMPTZ NOT NULL
);
GRANT SELECT, INSERT, UPDATE ON lmuml.fixture_backfill_attempts TO "${importer}";

-- A snapshot for a former participant must not make a rescheduled fixture look complete.
CREATE VIEW lmuml.finished_fixture_coverage AS
SELECT m.id, m.season_id, m.api_football_id, m.kickoff_at,
       e.match_id IS NOT NULL AS events,
       (SELECT count(*) = 2 FROM lmuml.match_lineups l WHERE l.match_id = m.id
         AND l.team_id = CASE l.side WHEN 'HOME' THEN m.home_team_id ELSE m.away_team_id END) AS lineups,
       (SELECT count(*) = 2 FROM lmuml.match_statistics t WHERE t.match_id = m.id
         AND t.team_id = CASE t.side WHEN 'HOME' THEN m.home_team_id ELSE m.away_team_id END) AS statistics,
       p.match_id IS NOT NULL AND (SELECT count(DISTINCT side) = 2 FROM lmuml.match_player_statistics ps
          WHERE ps.match_id = m.id) AS players,
       a.attempted_at
FROM lmuml.matches m
LEFT JOIN lmuml.match_event_snapshots e ON e.match_id = m.id
    AND e.home_team_id = m.home_team_id AND e.away_team_id = m.away_team_id
LEFT JOIN lmuml.match_player_stat_snapshots p ON p.match_id = m.id
    AND p.home_team_id = m.home_team_id AND p.away_team_id = m.away_team_id
LEFT JOIN lmuml.fixture_backfill_attempts a ON a.match_id = m.id
WHERE m.provider_status IN ('FT', 'AET', 'PEN') AND m.kickoff_at <= statement_timestamp();

CREATE VIEW lmuml.fixture_backfill_candidates AS
SELECT f.* FROM lmuml.finished_fixture_coverage f
JOIN lmuml.seasons s ON f.season_id = s.id
JOIN lmuml.competitions c ON s.competition_id = c.id
WHERE s.code = concat('api-football-', c.api_football_id, '-', s.start_year)
  AND f.api_football_id IS NOT NULL
  AND (f.attempted_at IS NULL OR f.attempted_at < statement_timestamp() - interval '24 hours')
  AND ((NOT events AND s.coverage->'fixtures'->>'events' = 'true')
    OR (NOT lineups AND s.coverage->'fixtures'->>'lineups' = 'true')
    OR (NOT statistics AND s.coverage->'fixtures'->>'statistics_fixtures' = 'true')
    OR (NOT players AND s.coverage->'fixtures'->>'statistics_players' = 'true'));
GRANT SELECT ON lmuml.finished_fixture_coverage, lmuml.fixture_backfill_candidates TO "${runtime}", "${importer}";
