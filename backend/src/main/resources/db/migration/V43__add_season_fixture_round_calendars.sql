CREATE TABLE lmuml.season_fixture_round_calendars (
    season_id UUID PRIMARY KEY REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    captured_at TIMESTAMPTZ NOT NULL,
    rounds JSONB NOT NULL CHECK (jsonb_typeof(rounds) = 'array')
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES',
        'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES', 'ROUND_CALENDAR'
    ));

GRANT SELECT ON lmuml.season_fixture_round_calendars TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.season_fixture_round_calendars TO "${importer}";
