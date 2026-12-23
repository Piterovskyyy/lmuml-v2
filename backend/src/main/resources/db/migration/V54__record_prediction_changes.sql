CREATE TABLE lmuml.prediction_changes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES lmuml.players(id) ON DELETE CASCADE,
    match_id UUID NOT NULL REFERENCES lmuml.matches(id) ON DELETE CASCADE,
    home_team_id UUID NOT NULL REFERENCES lmuml.teams(id),
    away_team_id UUID NOT NULL REFERENCES lmuml.teams(id),
    home_goals SMALLINT NOT NULL CHECK (home_goals BETWEEN 0 AND 99),
    away_goals SMALLINT NOT NULL CHECK (away_goals BETWEEN 0 AND 99),
    revision UUID NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('INITIAL', 'SAVED', 'CHANGED', 'WITHDRAWN')),
    recorded_at TIMESTAMPTZ,
    CHECK ((action = 'INITIAL') = (recorded_at IS NULL)),
    UNIQUE (revision, action)
);

CREATE INDEX prediction_changes_player_match_idx ON lmuml.prediction_changes (player_id, match_id, id DESC);

-- A pre-existing pick has no trustworthy submission time.
INSERT INTO lmuml.prediction_changes
    (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals, revision, action)
SELECT player_id, match_id, home_team_id, away_team_id, home_goals, away_goals, revision, 'INITIAL'
FROM lmuml.player_predictions;

GRANT SELECT, INSERT ON lmuml.prediction_changes TO "${runtime}";
