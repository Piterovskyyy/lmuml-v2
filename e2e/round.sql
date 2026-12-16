-- Extend only the disposable rehearsal round. 7001 is the seeded FC Północ fixture.
BEGIN;

INSERT INTO lmuml.teams (id, name, api_football_id)
SELECT gen_random_uuid(), 'Klub ' || n, 9000 + n
FROM generate_series(3, 32) AS n;

INSERT INTO lmuml.matches (id, season_id, api_football_id, api_round, provider_status,
                           home_team_id, away_team_id, kickoff_at)
SELECT gen_random_uuid(), first.season_id, 8000 + n, first.api_round, 'NS',
       h.id, a.id, first.kickoff_at + (n - 1) * interval '1 minute'
FROM lmuml.matches first
CROSS JOIN generate_series(2, 16) AS n
JOIN lmuml.teams h ON h.api_football_id = 9000 + 2*n - 1
JOIN lmuml.teams a ON a.api_football_id = 9000 + 2*n
WHERE first.api_football_id = 7001;

INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
SELECT id, season_id, 'rehearsal-upcoming'
FROM lmuml.matches WHERE api_football_id BETWEEN 8002 AND 8016;

COMMIT;
