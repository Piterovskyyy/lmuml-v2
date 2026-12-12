CREATE TABLE lmuml.match_preview_head_to_head (
    first_team_provider_id BIGINT NOT NULL CHECK (first_team_provider_id > 0),
    second_team_provider_id BIGINT NOT NULL CHECK (second_team_provider_id > first_team_provider_id),
    captured_at TIMESTAMPTZ NOT NULL,
    items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),
    PRIMARY KEY (first_team_provider_id, second_team_provider_id)
);

CREATE TABLE lmuml.match_preview_team_form (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_provider_id BIGINT NOT NULL CHECK (team_provider_id > 0),
    captured_at TIMESTAMPTZ NOT NULL,
    recent_form TEXT CHECK (recent_form ~ '^[WDL]{1,5}$'),
    played INTEGER CHECK (played >= 0),
    won INTEGER CHECK (won >= 0),
    drawn INTEGER CHECK (drawn >= 0),
    lost INTEGER CHECK (lost >= 0),
    goals_for INTEGER CHECK (goals_for >= 0),
    goals_against INTEGER CHECK (goals_against >= 0),
    clean_sheets INTEGER CHECK (clean_sheets >= 0),
    PRIMARY KEY (season_id, team_provider_id)
);

CREATE TABLE lmuml.match_preview_absences (
    match_id UUID PRIMARY KEY REFERENCES lmuml.matches (id) ON DELETE CASCADE,
    home_team_provider_id BIGINT NOT NULL CHECK (home_team_provider_id > 0),
    away_team_provider_id BIGINT NOT NULL CHECK (away_team_provider_id > 0 AND away_team_provider_id <> home_team_provider_id),
    captured_at TIMESTAMPTZ NOT NULL,
    items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array')
);

ALTER TABLE lmuml.api_football_pro_usage
    DROP CONSTRAINT api_football_pro_usage_kind_check,
    ADD CONSTRAINT api_football_pro_usage_kind_check CHECK (kind IN (
        'LEAGUES', 'FIXTURES', 'FIXTURE_DETAILS', 'STANDINGS',
        'TOP_SCORERS', 'TOP_ASSISTS', 'TOP_YELLOW_CARDS', 'TOP_RED_CARDS',
        'HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES'
    ));

CREATE TABLE lmuml.match_preview_sync_attempts (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('HEAD_TO_HEAD', 'TEAM_FORM', 'INJURIES')),
    subject TEXT NOT NULL,
    attempted_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (season_id, kind, subject)
);

GRANT SELECT ON lmuml.match_preview_head_to_head, lmuml.match_preview_team_form, lmuml.match_preview_absences
    TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.match_preview_head_to_head, lmuml.match_preview_team_form,
    lmuml.match_preview_absences, lmuml.match_preview_sync_attempts
    TO "${importer}";
