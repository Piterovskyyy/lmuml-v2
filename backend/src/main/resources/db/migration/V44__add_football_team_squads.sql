CREATE TABLE lmuml.football_team_squads (
    team_id UUID PRIMARY KEY REFERENCES lmuml.teams (id) ON DELETE CASCADE,
    captured_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE lmuml.football_team_squad_entries (
    team_id UUID NOT NULL REFERENCES lmuml.football_team_squads (team_id) ON DELETE CASCADE,
    player_provider_id BIGINT NOT NULL REFERENCES lmuml.football_players (api_football_id),
    shirt_number INTEGER CHECK (shirt_number BETWEEN 0 AND 999),
    age INTEGER CHECK (age BETWEEN 1 AND 120),
    position TEXT CHECK (position IN ('GOALKEEPER', 'DEFENDER', 'MIDFIELDER', 'FORWARD')),
    PRIMARY KEY (team_id, player_provider_id)
);

CREATE TABLE lmuml.football_team_squad_sync_attempts (
    team_id UUID PRIMARY KEY REFERENCES lmuml.teams (id) ON DELETE CASCADE,
    attempted_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES', 'PLAYER_CAREER_TEAMS', 'PLAYER_TRANSFERS', 'VENUES',
        'PLAYER_PROFILES', 'PLAYER_TROPHIES', 'PLAYER_ABSENCES', 'ROUND_CALENDAR', 'TEAM_SQUADS'
    ));

GRANT SELECT ON lmuml.football_team_squads, lmuml.football_team_squad_entries TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_team_squads, lmuml.football_team_squad_sync_attempts TO "${importer}";
GRANT SELECT, INSERT, DELETE ON lmuml.football_team_squad_entries TO "${importer}";
