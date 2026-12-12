CREATE TABLE lmuml.match_half_statistics (
    match_id UUID NOT NULL REFERENCES lmuml.matches (id) ON DELETE CASCADE,
    period TEXT NOT NULL CHECK (period IN ('FIRST_HALF', 'SECOND_HALF')),
    side TEXT NOT NULL CHECK (side IN ('HOME', 'AWAY')),
    team_id UUID NOT NULL REFERENCES lmuml.teams (id),
    captured_at TIMESTAMPTZ NOT NULL,
    shots_total INTEGER CHECK (shots_total >= 0),
    shots_on_target INTEGER CHECK (shots_on_target >= 0),
    possession_percent NUMERIC(5, 2) CHECK (possession_percent BETWEEN 0 AND 100),
    corners INTEGER CHECK (corners >= 0),
    fouls INTEGER CHECK (fouls >= 0),
    saves INTEGER CHECK (saves >= 0),
    PRIMARY KEY (match_id, period, side)
);

CREATE TABLE lmuml.match_half_statistics_attempts (
    match_id UUID PRIMARY KEY REFERENCES lmuml.matches (id) ON DELETE CASCADE,
    home_team_id UUID NOT NULL REFERENCES lmuml.teams (id),
    away_team_id UUID NOT NULL REFERENCES lmuml.teams (id),
    attempted_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL CHECK (attempts > 0),
    CHECK (home_team_id <> away_team_id)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES',
        'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES', 'ROUND_CALENDAR', 'TEAM_SQUADS',
        'FIXTURE_HALF_STATISTICS'
    ));

GRANT SELECT ON lmuml.match_half_statistics TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.match_half_statistics, lmuml.match_half_statistics_attempts TO "${importer}";
