CREATE TABLE lmuml.season_team_profiles (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_id UUID NOT NULL REFERENCES lmuml.teams (id) ON DELETE CASCADE,
    captured_at TIMESTAMPTZ NOT NULL,
    code TEXT CHECK (char_length(code) BETWEEN 1 AND 12),
    country TEXT CHECK (char_length(country) BETWEEN 1 AND 120),
    founded INTEGER CHECK (founded BETWEEN 1000 AND 9999),
    stadium_name TEXT CHECK (char_length(stadium_name) BETWEEN 1 AND 200),
    stadium_city TEXT CHECK (char_length(stadium_city) BETWEEN 1 AND 120),
    stadium_capacity INTEGER CHECK (stadium_capacity > 0),
    stadium_image_url TEXT CHECK (char_length(stadium_image_url) BETWEEN 1 AND 500),
    PRIMARY KEY (season_id, team_id)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES'
    ));

GRANT SELECT ON lmuml.season_team_profiles TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.season_team_profiles TO "${importer}";
