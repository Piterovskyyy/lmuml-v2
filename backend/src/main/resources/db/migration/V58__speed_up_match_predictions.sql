-- The primary key starts with the player, but the ranking and the round recap read every pick of a match.
CREATE INDEX player_predictions_match_idx ON lmuml.player_predictions (match_id);

-- The same rows as in V26. PostgreSQL treats the three equalities as independent and expects a few picks instead
-- of thousands, so it reads every other table once per pick. CASE keeps the team comparison out of that estimate.
CREATE OR REPLACE VIEW lmuml.current_player_predictions WITH (security_invoker = true) AS
SELECT p.player_id, p.match_id, p.home_goals, p.away_goals
FROM lmuml.player_predictions p
JOIN lmuml.matches m ON m.id = p.match_id
    AND CASE WHEN m.home_team_id = p.home_team_id AND m.away_team_id = p.away_team_id THEN TRUE ELSE FALSE END;
