ALTER TABLE lmuml.player_predictions
    ADD COLUMN home_team_id UUID REFERENCES lmuml.teams (id),
    ADD COLUMN away_team_id UUID REFERENCES lmuml.teams (id);

-- Historical predictions have no independent record of the teams seen at submission.
UPDATE lmuml.player_predictions p
SET home_team_id = m.home_team_id, away_team_id = m.away_team_id
FROM lmuml.matches m
WHERE m.id = p.match_id;

ALTER TABLE lmuml.player_predictions
    ALTER COLUMN home_team_id SET NOT NULL,
    ALTER COLUMN away_team_id SET NOT NULL,
    ADD CONSTRAINT player_predictions_distinct_teams CHECK (home_team_id <> away_team_id);

GRANT UPDATE (home_team_id, away_team_id) ON lmuml.player_predictions TO "${runtime}";

CREATE VIEW lmuml.current_player_predictions WITH (security_invoker = true) AS
SELECT p.player_id, p.match_id, p.home_goals, p.away_goals
FROM lmuml.player_predictions p
JOIN lmuml.matches m ON m.id = p.match_id
    AND m.home_team_id = p.home_team_id AND m.away_team_id = p.away_team_id;

GRANT SELECT ON lmuml.current_player_predictions TO "${runtime}";
