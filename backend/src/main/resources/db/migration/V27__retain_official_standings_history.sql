CREATE TABLE lmuml.season_standings_history (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    team_id UUID NOT NULL REFERENCES lmuml.teams (id),
    captured_at TIMESTAMPTZ NOT NULL,
    position INTEGER NOT NULL CHECK (position > 0),
    played INTEGER NOT NULL CHECK (played >= 0),
    points INTEGER NOT NULL,
    PRIMARY KEY (season_id, team_id, captured_at),
    UNIQUE (season_id, captured_at, position)
);

-- Only an existing provider observation with its matching projected rows can seed the history.
INSERT INTO lmuml.season_standings_history (season_id, team_id, captured_at, position, played, points)
SELECT standing.season_id, standing.team_id, standing.captured_at,
       standing.position, standing.played, standing.points
FROM lmuml.season_standings standing
JOIN lmuml.seasons season ON season.id = standing.season_id
JOIN lmuml.competitions competition ON competition.id = season.competition_id
JOIN lmuml.api_football_snapshots snapshot
  ON snapshot.endpoint = 'standings'
 AND snapshot.league_id = competition.api_football_id
 AND snapshot.season = season.start_year
 AND snapshot.captured_at = standing.captured_at
WHERE snapshot.payload->>'get' = 'standings'
  AND jsonb_typeof(snapshot.payload->'response') = 'array';

GRANT SELECT ON lmuml.season_standings_history TO "${runtime}";
GRANT SELECT, INSERT ON lmuml.season_standings_history TO "${importer}";
