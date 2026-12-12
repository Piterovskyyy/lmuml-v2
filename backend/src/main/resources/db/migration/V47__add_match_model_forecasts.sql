CREATE TABLE lmuml.match_model_forecasts (
    match_id UUID PRIMARY KEY REFERENCES lmuml.matches (id) ON DELETE CASCADE,
    home_team_id UUID NOT NULL REFERENCES lmuml.teams (id),
    away_team_id UUID NOT NULL REFERENCES lmuml.teams (id),
    kickoff_at TIMESTAMPTZ NOT NULL,
    captured_at TIMESTAMPTZ NOT NULL,
    home_percent SMALLINT NOT NULL CHECK (home_percent BETWEEN 0 AND 100),
    draw_percent SMALLINT NOT NULL CHECK (draw_percent BETWEEN 0 AND 100),
    away_percent SMALLINT NOT NULL CHECK (away_percent BETWEEN 0 AND 100),
    CHECK (home_team_id <> away_team_id),
    CHECK (captured_at < kickoff_at),
    CHECK (home_percent + draw_percent + away_percent BETWEEN 99 AND 101)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES',
        'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES', 'ROUND_CALENDAR', 'TEAM_SQUADS',
        'FIXTURE_HALF_STATISTICS', 'PLAYER_STATISTICS_SEASONS', 'PLAYER_HISTORICAL_STATISTICS', 'MODEL_FORECASTS'
    ));

ALTER TABLE lmuml.match_preview_sync_attempts
    DROP CONSTRAINT match_preview_sync_attempts_kind_check,
    ADD CONSTRAINT match_preview_sync_attempts_kind_check
        CHECK (kind IN ('HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'MODEL_FORECASTS'));

GRANT SELECT ON lmuml.match_model_forecasts TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.match_model_forecasts TO "${importer}";
GRANT SELECT ON lmuml.betting_rounds, lmuml.betting_round_groups, lmuml.betting_round_matches TO "${importer}";
