-- Fictional lineups, events and statistics for FC Północ – KS Południe.
INSERT INTO lmuml.match_statistics (
    match_id, side, captured_at, shots_total, shots_on_target, possession_percent, corners, fouls, saves, team_id
)
SELECT m.id, stat.side, CURRENT_TIMESTAMP, stat.shots_total, stat.shots_on_target, stat.possession,
       stat.corners, stat.fouls, stat.saves,
       CASE stat.side WHEN 'HOME' THEN m.home_team_id ELSE m.away_team_id END
FROM lmuml.matches m CROSS JOIN (
    VALUES ('HOME', 15, 6, 58.50, 7, 9, 3), ('AWAY', 10, 4, 41.50, 4, 12, 4)
) AS stat(side, shots_total, shots_on_target, possession, corners, fouls, saves)
WHERE m.id = '30000000-0000-0000-0000-000000000001'
ON CONFLICT (match_id, side) DO NOTHING;

INSERT INTO lmuml.match_lineups(match_id, side, team_id, captured_at, formation, coach_name)
SELECT id, 'HOME', home_team_id, CURRENT_TIMESTAMP, '4-3-3', 'Adam Nurt'
FROM lmuml.matches WHERE id = '30000000-0000-0000-0000-000000000001'
UNION ALL
SELECT id, 'AWAY', away_team_id, CURRENT_TIMESTAMP, '4-2-3-1', 'Józef Polana'
FROM lmuml.matches WHERE id = '30000000-0000-0000-0000-000000000001'
ON CONFLICT (match_id, side) DO NOTHING;

WITH lineup(side, player, shirt, position, coordinates, starter) AS (
    VALUES
        ('HOME', 'Bruno Wrzos',   1, 'GOALKEEPER', '1:1', TRUE),
        ('HOME', 'Marek Liść',    2, 'DEFENDER', '2:1', TRUE),
        ('HOME', 'Oskar Brzeg',   4, 'DEFENDER', '2:2', TRUE),
        ('HOME', 'Igor Fala',     5, 'DEFENDER', '2:3', TRUE),
        ('HOME', 'Rafał Grot',    3, 'DEFENDER', '2:4', TRUE),
        ('HOME', 'Filip Cedr',    6, 'MIDFIELDER', '3:1', TRUE),
        ('HOME', 'Iwo Świt',      8, 'MIDFIELDER', '3:2', TRUE),
        ('HOME', 'Kamil Płomień', 10, 'MIDFIELDER', '3:3', TRUE),
        ('HOME', 'Milan Iskra',    7, 'FORWARD', '4:1', TRUE),
        ('HOME', 'Leon Most',      9, 'FORWARD', '4:2', TRUE),
        ('HOME', 'Natan Kłos',    11, 'FORWARD', '4:3', TRUE),
        ('HOME', 'Jan Rzeczny',   18, 'MIDFIELDER', NULL, FALSE),
        ('HOME', 'Robert Las',    21, 'FORWARD', NULL, FALSE),
        ('AWAY', 'Karol Szron',    1, 'GOALKEEPER', '1:1', TRUE),
        ('AWAY', 'Adam Rój',      2, 'DEFENDER', '2:1', TRUE),
        ('AWAY', 'Norbert Buk',   4, 'DEFENDER', '2:2', TRUE),
        ('AWAY', 'Antoni Kamień', 5, 'DEFENDER', '2:3', TRUE),
        ('AWAY', 'Marcin Szczyt', 3, 'DEFENDER', '2:4', TRUE),
        ('AWAY', 'Tymon Korzeń',  6, 'MIDFIELDER', '3:1', TRUE),
        ('AWAY', 'Daniel Ogień',  8, 'MIDFIELDER', '3:2', TRUE),
        ('AWAY', 'Ernest Kłos',   7, 'MIDFIELDER', '4:1', TRUE),
        ('AWAY', 'Niko Zdrój',   10, 'MIDFIELDER', '4:2', TRUE),
        ('AWAY', 'Tadeusz Dąb',  11, 'MIDFIELDER', '4:3', TRUE),
        ('AWAY', 'Patryk Noc',    9, 'FORWARD', '5:1', TRUE),
        ('AWAY', 'Piotr Żagiel', 19, 'FORWARD', NULL, FALSE),
        ('AWAY', 'Aleks Jodła',  20, 'MIDFIELDER', NULL, FALSE)
)
INSERT INTO lmuml.match_lineup_players(
    match_id, side, starter, position_index, player_name, shirt_number, position, grid_row, grid_column, provider_player_id
)
SELECT '30000000-0000-0000-0000-000000000001', side, starter,
       row_number() OVER (PARTITION BY side, starter ORDER BY coordinates, shirt) - 1,
       player, shirt, position, split_part(coordinates, ':', 1)::int,
       split_part(coordinates, ':', 2)::int, shirt + CASE side WHEN 'HOME' THEN 9100 ELSE 9200 END
FROM lineup
ON CONFLICT (match_id, side, starter, position_index) DO NOTHING;

INSERT INTO lmuml.match_event_snapshots(match_id, captured_at, home_team_id, away_team_id)
SELECT id, CURRENT_TIMESTAMP, home_team_id, away_team_id
FROM lmuml.matches WHERE id = '30000000-0000-0000-0000-000000000001'
ON CONFLICT (match_id) DO NOTHING;

INSERT INTO lmuml.match_events(
    match_id, position, minute, added_time, side, kind, player_name, related_player_name, provider_player_id, related_provider_player_id
)
SELECT '30000000-0000-0000-0000-000000000001'::uuid, details.*
FROM (VALUES
    (0, 19, NULL::int, 'HOME', 'GOAL', 'Leon Most', 'Iwo Świt', 9109, 9108),
    (1, 37, NULL::int, 'AWAY', 'YELLOW_CARD', 'Daniel Ogień', NULL, 9208, NULL),
    (2, 54, NULL::int, 'AWAY', 'GOAL', 'Patryk Noc', 'Niko Zdrój', 9209, 9210),
    (3, 63, NULL::int, 'HOME', 'SUBSTITUTION', 'Iwo Świt', 'Jan Rzeczny', 9108, 9118),
    (4, 78, NULL::int, 'HOME', 'GOAL', 'Milan Iskra', 'Jan Rzeczny', 9107, 9118),
    (5, 90, 2, 'AWAY', 'YELLOW_CARD', 'Tymon Korzeń', NULL, 9206, NULL)
) details
ON CONFLICT (match_id, position) DO NOTHING;

INSERT INTO lmuml.match_player_stat_snapshots(match_id, captured_at, home_team_id, away_team_id)
SELECT id, CURRENT_TIMESTAMP, home_team_id, away_team_id
FROM lmuml.matches WHERE id = '30000000-0000-0000-0000-000000000001'
ON CONFLICT (match_id) DO NOTHING;

INSERT INTO lmuml.match_player_statistics (
    match_id, side, position_index, provider_player_id, name, shirt_number, position, minutes,
    rating, goals, assists, shots_total, shots_on_target, passes_total, key_passes, tackles, saves
)
SELECT match_id, side,
       row_number() OVER (PARTITION BY side ORDER BY (provider_player_id IN (9107, 9109, 9209)) DESC, position_index) - 1,
       provider_player_id, player_name, shirt_number, position,
       CASE provider_player_id WHEN 9108 THEN 63 WHEN 9118 THEN 27 ELSE 90 END,
       CASE provider_player_id WHEN 9107 THEN 8.45 WHEN 9109 THEN 8.15 WHEN 9209 THEN 7.60
            ELSE 6.40 + (shirt_number % 7) / 10.0 END,
       CASE WHEN provider_player_id IN (9107, 9109, 9209) THEN 1 ELSE 0 END,
       CASE WHEN provider_player_id IN (9108, 9118, 9210) THEN 1 ELSE 0 END,
       CASE position WHEN 'FORWARD' THEN 3 WHEN 'MIDFIELDER' THEN 1 ELSE 0 END,
       CASE position WHEN 'FORWARD' THEN 2 ELSE 0 END,
       24 + shirt_number * 3, shirt_number % 5, shirt_number % 4,
       CASE WHEN provider_player_id = 9101 THEN 3 WHEN provider_player_id = 9201 THEN 4 ELSE 0 END
FROM lmuml.match_lineup_players
WHERE match_id = '30000000-0000-0000-0000-000000000001'
  AND (starter OR provider_player_id = 9118)
ON CONFLICT (match_id, side, provider_player_id) DO NOTHING;
