CREATE TABLE lmuml.season_team_player_entries (
    season_id UUID NOT NULL,
    team_id UUID NOT NULL,
    player_provider_id BIGINT NOT NULL REFERENCES lmuml.football_players (api_football_id),
    position TEXT CHECK (position IN ('GOALKEEPER', 'DEFENDER', 'MIDFIELDER', 'FORWARD')),
    appearances INTEGER CHECK (appearances >= 0),
    starts INTEGER CHECK (starts >= 0 AND starts <= appearances),
    minutes INTEGER CHECK (minutes >= 0),
    goals INTEGER CHECK (goals >= 0),
    assists INTEGER CHECK (assists >= 0),
    yellow_cards INTEGER CHECK (yellow_cards >= 0),
    red_cards INTEGER CHECK (red_cards >= 0),
    average_rating NUMERIC CHECK (average_rating BETWEEN 0 AND 10),
    PRIMARY KEY (season_id, team_id, player_provider_id),
    FOREIGN KEY (season_id, team_id) REFERENCES lmuml.season_team_players (season_id, team_id) ON DELETE CASCADE
);

INSERT INTO lmuml.season_team_player_entries (
    season_id, team_id, player_provider_id, position, appearances, starts, minutes,
    goals, assists, yellow_cards, red_cards, average_rating
)
SELECT roster.season_id, roster.team_id, player.id, player.position, player.appearances, player.starts,
       player.minutes, player.goals, player.assists, player."yellowCards", player."redCards", player."averageRating"
FROM lmuml.season_team_players roster
CROSS JOIN LATERAL jsonb_array_elements(roster.items) AS item(value)
CROSS JOIN LATERAL jsonb_to_record(item.value) AS player(
    id BIGINT, position TEXT, appearances INTEGER, starts INTEGER, minutes INTEGER,
    goals INTEGER, assists INTEGER, "yellowCards" INTEGER, "redCards" INTEGER, "averageRating" NUMERIC
)
WHERE jsonb_typeof(item.value->'id') = 'number';

-- A newer snapshot can omit nationality while an older roster still has it.
WITH known_nationalities AS (
    SELECT DISTINCT ON (player.id) player.id, player.nationality
    FROM lmuml.season_team_players roster
    CROSS JOIN LATERAL jsonb_array_elements(roster.items) AS item(value)
    CROSS JOIN LATERAL jsonb_to_record(item.value) AS player(id BIGINT, nationality TEXT)
    WHERE jsonb_typeof(item.value->'id') = 'number'
      AND char_length(player.nationality) BETWEEN 1 AND 120 AND btrim(player.nationality) <> ''
    ORDER BY player.id, roster.captured_at DESC, roster.season_id, roster.team_id
)
UPDATE lmuml.football_players catalog
SET nationality = known.nationality
FROM known_nationalities known
WHERE catalog.api_football_id = known.id AND catalog.nationality IS NULL;

ALTER TABLE lmuml.season_team_players DROP COLUMN items;

CREATE INDEX season_team_player_entries_player_idx
    ON lmuml.season_team_player_entries (player_provider_id);

GRANT SELECT ON lmuml.season_team_player_entries TO "${runtime}";
GRANT SELECT, INSERT, DELETE ON lmuml.season_team_player_entries TO "${importer}";
