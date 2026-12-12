CREATE TABLE lmuml.match_preview_team_recent_matches (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_provider_id BIGINT NOT NULL CHECK (team_provider_id > 0),
    captured_at TIMESTAMPTZ NOT NULL,
    items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 5),
    PRIMARY KEY (season_id, team_provider_id)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES'
    ));

ALTER TABLE lmuml.match_preview_sync_attempts
    DROP CONSTRAINT match_preview_sync_attempts_kind_check,
    ADD CONSTRAINT match_preview_sync_attempts_kind_check
        CHECK (kind IN ('HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES'));

GRANT SELECT ON lmuml.match_preview_team_recent_matches TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.match_preview_team_recent_matches TO "${importer}";
