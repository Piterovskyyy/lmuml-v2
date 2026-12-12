CREATE TABLE lmuml.football_player_statistics_seasons (
    player_provider_id BIGINT PRIMARY KEY REFERENCES lmuml.football_players (api_football_id),
    captured_at TIMESTAMPTZ NOT NULL,
    years JSONB NOT NULL CHECK (jsonb_typeof(years) = 'array')
);

CREATE TABLE lmuml.football_player_season_statistics (
    player_provider_id BIGINT NOT NULL REFERENCES lmuml.football_players (api_football_id),
    competition_id UUID NOT NULL REFERENCES lmuml.competitions (id) ON DELETE CASCADE,
    season_year INTEGER NOT NULL CHECK (season_year BETWEEN 1000 AND 9999),
    attempted_at TIMESTAMPTZ,
    captured_at TIMESTAMPTZ,
    items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
    PRIMARY KEY (player_provider_id, competition_id, season_year),
    CHECK (attempted_at IS NOT NULL OR captured_at IS NOT NULL)
);

ALTER TABLE lmuml.football_player_career_sync_attempts
    DROP CONSTRAINT football_player_career_sync_attempts_kind_check,
    ADD CONSTRAINT football_player_career_sync_attempts_kind_check
        CHECK (kind IN (
            'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES',
            'PLAYER_STATISTICS_SEASONS'
        ));

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES',
        'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES', 'ROUND_CALENDAR', 'TEAM_SQUADS',
        'FIXTURE_HALF_STATISTICS', 'PLAYER_STATISTICS_SEASONS', 'PLAYER_HISTORICAL_STATISTICS'
    ));

GRANT SELECT ON lmuml.football_player_season_statistics TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_player_statistics_seasons,
    lmuml.football_player_season_statistics TO "${importer}";
