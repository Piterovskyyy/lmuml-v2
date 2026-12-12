CREATE TABLE lmuml.football_player_career (
    player_provider_id BIGINT PRIMARY KEY CHECK (player_provider_id > 0),
    teams_captured_at TIMESTAMPTZ,
    teams_items JSONB CHECK (jsonb_typeof(teams_items) = 'array'),
    transfers_captured_at TIMESTAMPTZ,
    transfers_items JSONB CHECK (jsonb_typeof(transfers_items) = 'array'),
    CHECK ((teams_captured_at IS NULL) = (teams_items IS NULL)),
    CHECK ((transfers_captured_at IS NULL) = (transfers_items IS NULL)),
    CHECK (teams_captured_at IS NOT NULL OR transfers_captured_at IS NOT NULL)
);

CREATE TABLE lmuml.football_player_career_sync_attempts (
    kind TEXT NOT NULL CHECK (kind IN ('PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS')),
    player_provider_id BIGINT NOT NULL CHECK (player_provider_id > 0),
    attempted_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (kind, player_provider_id)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS'
    ));

GRANT SELECT ON lmuml.football_player_career TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_player_career, lmuml.football_player_career_sync_attempts
    TO "${importer}";
