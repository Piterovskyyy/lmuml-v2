CREATE TABLE lmuml.match_preview_team_league_positions (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_provider_id BIGINT NOT NULL CHECK (team_provider_id > 0),
    captured_at TIMESTAMPTZ NOT NULL,
    league_name TEXT NOT NULL CHECK (btrim(league_name) <> '' AND length(league_name) <= 200),
    position INTEGER NOT NULL CHECK (position > 0),
    PRIMARY KEY (season_id, team_provider_id)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES',
        'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES', 'ROUND_CALENDAR', 'TEAM_SQUADS',
        'FIXTURE_HALF_STATISTICS', 'PLAYER_STATISTICS_SEASONS', 'PLAYER_HISTORICAL_STATISTICS', 'MODEL_FORECASTS',
        'TEAM_LEAGUE_POSITIONS'
    ));

ALTER TABLE lmuml.match_preview_sync_attempts
    DROP CONSTRAINT match_preview_sync_attempts_kind_check,
    ADD CONSTRAINT match_preview_sync_attempts_kind_check
        CHECK (kind IN ('HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'MODEL_FORECASTS',
                        'TEAM_LEAGUE_POSITIONS'));

GRANT SELECT ON lmuml.match_preview_team_league_positions TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.match_preview_team_league_positions TO "${importer}";
