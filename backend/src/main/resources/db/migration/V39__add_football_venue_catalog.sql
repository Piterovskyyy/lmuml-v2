CREATE TABLE lmuml.football_venues (
    api_football_id BIGINT PRIMARY KEY CHECK (api_football_id > 0),
    name TEXT CHECK (char_length(name) BETWEEN 1 AND 200),
    address TEXT CHECK (char_length(address) BETWEEN 1 AND 300),
    city TEXT CHECK (char_length(city) BETWEEN 1 AND 120),
    country TEXT CHECK (char_length(country) BETWEEN 1 AND 120),
    capacity INTEGER CHECK (capacity > 0),
    surface TEXT CHECK (char_length(surface) BETWEEN 1 AND 120),
    image_url TEXT CHECK (char_length(image_url) BETWEEN 1 AND 500),
    captured_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE lmuml.football_venue_sync_attempts (
    venue_api_football_id BIGINT PRIMARY KEY CHECK (venue_api_football_id > 0),
    attempted_at TIMESTAMPTZ NOT NULL
);

-- A venue can be known by ID before its details have been imported.
ALTER TABLE lmuml.season_team_profiles
    ADD COLUMN stadium_api_football_id BIGINT CHECK (stadium_api_football_id > 0);

CREATE INDEX matches_venue_api_football_idx ON lmuml.matches (venue_api_football_id)
    WHERE venue_api_football_id IS NOT NULL;
CREATE INDEX season_team_profiles_stadium_api_football_idx ON lmuml.season_team_profiles (stadium_api_football_id)
    WHERE stadium_api_football_id IS NOT NULL;

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES'
    ));

GRANT SELECT ON lmuml.football_venues TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_venues, lmuml.football_venue_sync_attempts TO "${importer}";
