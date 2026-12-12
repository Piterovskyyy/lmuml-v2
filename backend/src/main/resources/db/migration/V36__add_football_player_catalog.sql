CREATE TABLE lmuml.football_players (
    api_football_id BIGINT PRIMARY KEY CHECK (api_football_id > 0),
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200 AND btrim(name) <> ''),
    nationality TEXT CHECK (char_length(nationality) BETWEEN 1 AND 120 AND btrim(nationality) <> ''),
    profile_captured_at TIMESTAMPTZ,
    photo_url TEXT NOT NULL
);

-- Only imported match data can seed identities. Demo IDs only identify players in that demo.
WITH provider_matches AS (
    SELECT m.id, m.home_team_id, m.away_team_id
    FROM lmuml.matches m
    JOIN lmuml.seasons s ON s.id = m.season_id
    JOIN lmuml.competitions c ON c.id = s.competition_id
    WHERE s.code = concat('api-football-', c.api_football_id, '-', s.start_year)
), known_players AS (
    SELECT player.id, player.name, player.nationality, roster.captured_at,
           roster.captured_at AS profile_captured_at, 1 AS priority
    FROM lmuml.season_team_players roster
    CROSS JOIN LATERAL jsonb_to_recordset(roster.items) AS player(id BIGINT, name TEXT, nationality TEXT)
    UNION ALL
    SELECT player_id, player_name, NULL, captured_at, NULL, 2
    FROM lmuml.season_player_leaderboards
    UNION ALL
    SELECT p.provider_player_id, p.name, NULL, snapshot.captured_at, NULL, 3
    FROM lmuml.match_player_statistics p
    JOIN lmuml.match_player_stat_snapshots snapshot ON snapshot.match_id = p.match_id
    JOIN provider_matches m ON m.id = p.match_id
        AND snapshot.home_team_id = m.home_team_id AND snapshot.away_team_id = m.away_team_id
    UNION ALL
    SELECT p.provider_player_id, p.player_name, NULL, lineup.captured_at, NULL, 3
    FROM lmuml.match_lineup_players p
    JOIN lmuml.match_lineups lineup ON lineup.match_id = p.match_id AND lineup.side = p.side
    JOIN provider_matches m ON m.id = p.match_id
        AND lineup.team_id = CASE p.side WHEN 'HOME' THEN m.home_team_id ELSE m.away_team_id END
    UNION ALL
    SELECT player.id, player.name, NULL, snapshot.captured_at, NULL, 4
    FROM lmuml.match_events e
    JOIN lmuml.match_event_snapshots snapshot ON snapshot.match_id = e.match_id
    JOIN provider_matches m ON m.id = e.match_id
        AND snapshot.home_team_id = m.home_team_id AND snapshot.away_team_id = m.away_team_id
    CROSS JOIN LATERAL (VALUES (e.provider_player_id, e.player_name),
                               (e.related_provider_player_id, e.related_player_name)) AS player(id, name)
    WHERE e.side IS NOT NULL
)
INSERT INTO lmuml.football_players (api_football_id, name, nationality, profile_captured_at, photo_url)
SELECT DISTINCT ON (id) id, name, nationality, profile_captured_at,
       'https://media.api-sports.io/football/players/' || id || '.png'
FROM known_players
WHERE id > 0 AND char_length(name) BETWEEN 1 AND 200 AND btrim(name) <> ''
ORDER BY id, priority, captured_at DESC, name, nationality NULLS LAST;

ALTER TABLE lmuml.season_player_leaderboards
    ADD CONSTRAINT season_player_leaderboards_football_player
    FOREIGN KEY (player_id) REFERENCES lmuml.football_players (api_football_id);

CREATE INDEX season_player_leaderboards_player_idx ON lmuml.season_player_leaderboards (player_id);

GRANT SELECT ON lmuml.football_players TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_players TO "${importer}";
