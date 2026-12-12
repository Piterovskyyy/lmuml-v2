-- Fictional content for the dedicated demo database.
\set season_id '10000000-0000-0000-0000-000000000001'
\set competition_id '40000000-0000-0000-0000-000000000001'
\set league_id 9001

BEGIN;

DO $$
BEGIN
    IF current_database() <> 'lmuml_portfolio' OR current_user <> 'lmuml_demo_migrator' THEN
        RAISE EXCEPTION 'Use the dedicated portfolio database and migration role';
    END IF;
END;
$$;

LOCK TABLE lmuml.seasons IN EXCLUSIVE MODE;

DO $$
BEGIN
    IF EXISTS (SELECT FROM lmuml.seasons WHERE code <> 'portfolio-2026') THEN
        RAISE EXCEPTION 'The portfolio database contains a season outside the demo';
    END IF;
END;
$$;

SELECT NOT EXISTS (SELECT FROM lmuml.seasons) AS seed_needed
\gset

\if :seed_needed

INSERT INTO lmuml.competitions (id, code, name, api_football_id)
VALUES (:'competition_id', 'portfolio-league', 'Liga demonstracyjna', :league_id);

INSERT INTO lmuml.seasons (id, competition_id, code, name, start_year)
VALUES (:'season_id', :'competition_id', 'portfolio-2026', 'Demo · dane fikcyjne', 2026);

INSERT INTO lmuml.active_season (singleton, season_id)
VALUES (true, :'season_id');

INSERT INTO lmuml.teams (id, name, api_football_id)
SELECT ('20000000-0000-0000-0000-' || lpad(club_no::text, 12, '0'))::uuid, name, 200 + club_no
FROM (VALUES (1, 'FC Północ'), (2, 'KS Południe'), (3, 'AC Wschód'), (4, 'Zachód United'),
             (5, 'Sokół Portowy'), (6, 'Błękitni Park'), (7, 'FC Latarnia'), (8, 'Athletic Dolina'))
    AS clubs(club_no, name);

WITH schedule(match_no, round_no, home_no, away_no, kickoff_offset, kickoff_hour,
              home_goals, away_goals, halftime_home, halftime_away) AS (
    VALUES
        (1, 1, 1, 2, -14, 18, 2, 1, 1, 0),
        (2, 1, 3, 4, -14, 20, 1, 1, 0, 0),
        (3, 1, 5, 6, -13, 18, 4, 1, 2, 0),
        (4, 1, 7, 8, -13, 20, 1, 3, 0, 1),
        (5, 2, 1, 4,  -7, 18, 3, 1, 1, 0),
        (6, 2, 2, 3,  -7, 20, 0, 2, 0, 1),
        (7, 2, 5, 8,  -6, 18, 2, 2, 1, 1),
        (8, 2, 6, 7,  -6, 20, 1, 0, 0, 0),
        (9, 3, 1, 5,  30, 18, NULL, NULL, NULL, NULL),
        (10, 3, 2, 7, 30, 20, NULL, NULL, NULL, NULL),
        (11, 3, 3, 8, 31, 18, NULL, NULL, NULL, NULL),
        (12, 3, 4, 6, 31, 20, NULL, NULL, NULL, NULL)
)
INSERT INTO lmuml.matches (
    id, season_id, api_football_id, api_round, provider_status, home_team_id, away_team_id, kickoff_at,
    home_goals, away_goals, fulltime_home, fulltime_away, halftime_home, halftime_away
)
SELECT ('30000000-0000-0000-0000-' || lpad(match_no::text, 12, '0'))::uuid,
       :'season_id', 7000 + match_no, 'League Stage - ' || round_no,
       CASE WHEN home_goals IS NULL THEN 'NS' ELSE 'FT' END,
       home.id, away.id, CURRENT_DATE + make_interval(days => kickoff_offset, hours => kickoff_hour),
       home_goals, away_goals, home_goals, away_goals, halftime_home, halftime_away
FROM schedule
JOIN lmuml.teams home ON home.api_football_id = 200 + home_no
JOIN lmuml.teams away ON away.api_football_id = 200 + away_no;

INSERT INTO lmuml.betting_rounds (id, season_id, number, published_at)
SELECT ('50000000-0000-0000-0000-' || lpad(round_no::text, 12, '0'))::uuid, :'season_id',
       round_no, CURRENT_TIMESTAMP - make_interval(days => 25 - round_no * 5)
FROM generate_series(1, 3) AS rounds(round_no);

INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
SELECT season_id, 'portfolio-round-' || number, 'League Stage - ' || number, id
FROM lmuml.betting_rounds WHERE season_id = :'season_id';

INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
SELECT match.id, match.season_id, round_group.group_key
FROM lmuml.matches match
JOIN lmuml.betting_round_groups round_group
  ON round_group.season_id = match.season_id AND round_group.tournament_round = match.api_round
WHERE match.season_id = :'season_id';

WITH results AS (
    SELECT home_team_id AS team_id, home_goals AS scored, away_goals AS conceded, kickoff_at
    FROM lmuml.matches WHERE season_id = :'season_id' AND provider_status = 'FT'
    UNION ALL
    SELECT away_team_id, away_goals, home_goals, kickoff_at
    FROM lmuml.matches WHERE season_id = :'season_id' AND provider_status = 'FT'
), records AS (
    SELECT team_id, count(*) AS played,
           count(*) FILTER (WHERE scored > conceded) AS won,
           count(*) FILTER (WHERE scored = conceded) AS drawn,
           count(*) FILTER (WHERE scored < conceded) AS lost,
           sum(scored) AS goals_for, sum(conceded) AS goals_against,
           sum(scored - conceded) AS goal_difference,
           string_agg(CASE WHEN scored > conceded THEN 'W' WHEN scored = conceded THEN 'D' ELSE 'L' END,
                      '' ORDER BY kickoff_at) AS form
    FROM results GROUP BY team_id
)
INSERT INTO lmuml.season_standings (
    season_id, team_id, position, played, won, drawn, lost,
    goals_for, goals_against, goal_difference, points, form, captured_at
)
SELECT :'season_id', team_id,
       row_number() OVER (ORDER BY 3 * won + drawn DESC, goal_difference DESC, goals_for DESC, team_id),
       played, won, drawn, lost, goals_for, goals_against, goal_difference, 3 * won + drawn, form,
       CURRENT_TIMESTAMP
FROM records;

INSERT INTO lmuml.players (id, email, display_name, password_hash)
SELECT ('60000000-0000-0000-0000-' || lpad(number::text, 12, '0'))::uuid,
       'demo-' || number || '@example.test', name, repeat('0', 96)
FROM (VALUES (1, 'Maja z Trybun'), (2, 'Iga Gol'), (3, 'Aleks Trener'),
             (4, 'Kuba z Ławki'), (5, 'Hania Gwizdek'), (6, 'Leon Futbol')) AS players(number, name);

INSERT INTO lmuml.player_predictions (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals)
SELECT player.id, match.id, match.home_team_id, match.away_team_id,
       CASE WHEN player.email = 'demo-1@example.test' THEN match.home_goals
            ELSE (match.api_football_id + player.number) % 4 END,
       CASE WHEN player.email = 'demo-1@example.test' THEN match.away_goals
            ELSE (match.api_football_id * 3 + player.number) % 3 END
FROM (SELECT id, email, row_number() OVER (ORDER BY email) AS number FROM lmuml.players) player
CROSS JOIN lmuml.matches match
WHERE match.season_id = :'season_id' AND match.provider_status = 'FT';

\ir match-centre.sql

\endif

-- Keep a simulated match in progress alongside the four upcoming matches.
INSERT INTO lmuml.matches (
    id, season_id, api_football_id, api_round, provider_status, home_team_id, away_team_id,
    kickoff_at, elapsed_minutes, home_goals, away_goals, halftime_home, halftime_away
)
VALUES (
    '30000000-0000-0000-0000-000000000013', :'season_id', 7013, 'League Stage - 3', '2H',
    '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003',
    CURRENT_TIMESTAMP - INTERVAL '70 minutes', 67, 2, 1, 1, 0
)
ON CONFLICT (id) DO UPDATE SET kickoff_at = EXCLUDED.kickoff_at
WHERE lmuml.matches.kickoff_at < CURRENT_TIMESTAMP - INTERVAL '1 day';

INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
VALUES ('30000000-0000-0000-0000-000000000013', :'season_id', 'portfolio-round-3')
ON CONFLICT DO NOTHING;

INSERT INTO lmuml.player_predictions (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals)
SELECT player.id, match.id, match.home_team_id, match.away_team_id, pick.home, pick.away
FROM (VALUES (1, 1, 3), (2, 2, 1), (3, 1, 1), (4, 2, 1), (5, 0, 0), (6, 5, 5))
    AS pick(player_no, home, away)
JOIN lmuml.players player ON player.email = 'demo-' || pick.player_no || '@example.test'
JOIN lmuml.matches match ON match.id = '30000000-0000-0000-0000-000000000013'
ON CONFLICT (player_id, match_id) DO NOTHING;

-- These illustrative percentages belong to fictional teams and match results.
INSERT INTO lmuml.match_model_forecasts (
    match_id, home_team_id, away_team_id, kickoff_at, captured_at, home_percent, draw_percent, away_percent
)
SELECT match.id, match.home_team_id, match.away_team_id, match.kickoff_at, match.kickoff_at - INTERVAL '18 hours',
       forecast.home, forecast.draw, forecast.away
FROM (VALUES (7001, 62, 20, 18), (7002, 37, 39, 24), (7003, 54, 24, 22), (7004, 57, 20, 23),
             (7013, 52, 27, 21)) AS forecast(fixture, home, draw, away)
JOIN lmuml.matches match ON match.season_id = :'season_id' AND match.api_football_id = forecast.fixture
ON CONFLICT (match_id) DO UPDATE SET kickoff_at = EXCLUDED.kickoff_at, captured_at = EXCLUDED.captured_at
WHERE lmuml.match_model_forecasts.kickoff_at IS DISTINCT FROM EXCLUDED.kickoff_at;

-- Keep the original spacing between upcoming fixtures when a stored demo expires.
WITH expired AS (
    SELECT CURRENT_DATE + 30 - MIN(kickoff_at::date) AS days
    FROM lmuml.matches WHERE season_id = :'season_id' AND provider_status = 'NS'
), moved AS (
    UPDATE lmuml.matches
    SET kickoff_at = kickoff_at + make_interval(days => expired.days)
    FROM expired
    WHERE season_id = :'season_id' AND provider_status = 'NS' AND expired.days > 30
    RETURNING id
)
INSERT INTO lmuml.api_football_snapshots (endpoint, league_id, season, captured_at, payload)
SELECT 'fixtures', :league_id, 2026, CURRENT_TIMESTAMP, '{"get":"fixtures","errors":[],"source":"fictional-demo"}'
WHERE :'seed_needed'::boolean OR EXISTS (SELECT FROM moved);

COMMIT;
