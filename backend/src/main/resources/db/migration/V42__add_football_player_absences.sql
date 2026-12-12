CREATE TABLE lmuml.football_player_absences (
    player_provider_id BIGINT PRIMARY KEY REFERENCES lmuml.football_players (api_football_id),
    captured_at TIMESTAMPTZ NOT NULL,
    items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array')
);

ALTER TABLE lmuml.football_player_career_sync_attempts
    DROP CONSTRAINT football_player_career_sync_attempts_kind_check,
    ADD CONSTRAINT football_player_career_sync_attempts_kind_check
        CHECK (kind IN (
            'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES'
        ));

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES',
        'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES'
    ));

GRANT SELECT ON lmuml.football_player_absences TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_player_absences TO "${importer}";
