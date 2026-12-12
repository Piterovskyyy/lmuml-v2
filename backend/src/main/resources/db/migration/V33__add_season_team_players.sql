CREATE TABLE lmuml.season_team_players (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_id UUID NOT NULL REFERENCES lmuml.teams (id) ON DELETE CASCADE,
    captured_at TIMESTAMPTZ NOT NULL,
    items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 120),
    PRIMARY KEY (season_id, team_id)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS'
    ));

CREATE TABLE lmuml.season_team_player_sync_attempts (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_id UUID NOT NULL REFERENCES lmuml.teams (id) ON DELETE CASCADE,
    attempted_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (season_id, team_id)
);

GRANT SELECT ON lmuml.season_team_players TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.season_team_players TO "${importer}";
GRANT SELECT, INSERT, UPDATE ON lmuml.season_team_player_sync_attempts TO "${importer}";
