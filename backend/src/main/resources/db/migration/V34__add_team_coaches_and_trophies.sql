CREATE TABLE lmuml.season_team_coaches (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_id UUID NOT NULL REFERENCES lmuml.teams (id) ON DELETE CASCADE,
    coach_provider_id BIGINT NOT NULL CHECK (coach_provider_id > 0),
    captured_at TIMESTAMPTZ NOT NULL,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
    photo_url TEXT CHECK (char_length(photo_url) BETWEEN 1 AND 500),
    nationality TEXT CHECK (char_length(nationality) BETWEEN 1 AND 120),
    started_on DATE,
    ended_on DATE CHECK (ended_on >= started_on),
    PRIMARY KEY (season_id, team_id, coach_provider_id)
);

CREATE TABLE lmuml.coach_trophies (
    coach_provider_id BIGINT PRIMARY KEY CHECK (coach_provider_id > 0),
    captured_at TIMESTAMPTZ NOT NULL,
    items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array')
);

CREATE TABLE lmuml.football_coach_sync_attempts (
    kind TEXT NOT NULL CHECK (kind IN ('COACH_PROFILES', 'COACH_TROPHIES')),
    subject_id BIGINT NOT NULL CHECK (subject_id > 0),
    attempted_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (kind, subject_id)
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES', 'TEAM_RECENT_MATCHES', 'TEAM_PROFILES', 'TEAM_PLAYERS',
        'COACH_PROFILES', 'COACH_TROPHIES'
    ));

GRANT SELECT ON lmuml.season_team_coaches, lmuml.coach_trophies TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.season_team_coaches, lmuml.coach_trophies, lmuml.football_coach_sync_attempts
    TO "${importer}";
