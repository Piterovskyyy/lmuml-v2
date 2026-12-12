CREATE TABLE lmuml.football_player_profiles (
    player_provider_id BIGINT PRIMARY KEY REFERENCES lmuml.football_players (api_football_id),
    first_name TEXT CHECK (char_length(first_name) BETWEEN 1 AND 120),
    last_name TEXT CHECK (char_length(last_name) BETWEEN 1 AND 120),
    birth_date DATE,
    birth_place TEXT CHECK (char_length(birth_place) BETWEEN 1 AND 120),
    birth_country TEXT CHECK (char_length(birth_country) BETWEEN 1 AND 120),
    height_cm INTEGER CHECK (height_cm BETWEEN 1 AND 999),
    weight_kg INTEGER CHECK (weight_kg BETWEEN 1 AND 999),
    captured_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE lmuml.football_player_career_sync_attempts
    DROP CONSTRAINT football_player_career_sync_attempts_kind_check,
    ADD CONSTRAINT football_player_career_sync_attempts_kind_check
        CHECK (kind IN ('PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'PLAYER_PROFILES'));

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES', 'PLAYER_PROFILES'
    ));

GRANT SELECT ON lmuml.football_player_profiles TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_player_profiles TO "${importer}";
