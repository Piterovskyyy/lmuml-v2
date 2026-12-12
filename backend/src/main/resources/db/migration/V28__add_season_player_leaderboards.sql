CREATE TABLE lmuml.season_player_leaderboards (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('GOALS', 'ASSISTS', 'YELLOW_CARDS', 'RED_CARDS')),
    position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 20),
    player_id BIGINT NOT NULL CHECK (player_id > 0),
    player_name VARCHAR(200) NOT NULL,
    player_photo_url VARCHAR(1024),
    team_id BIGINT NOT NULL CHECK (team_id > 0),
    team_name VARCHAR(200) NOT NULL,
    team_logo_url VARCHAR(1024),
    appearances INTEGER CHECK (appearances >= 0),
    minutes INTEGER CHECK (minutes >= 0),
    value INTEGER NOT NULL CHECK (value >= 0),
    captured_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (season_id, category, position),
    UNIQUE (season_id, category, player_id)
);

ALTER TABLE lmuml.api_football_snapshots
    DROP CONSTRAINT api_football_snapshots_endpoint,
    ADD CONSTRAINT api_football_snapshots_endpoint CHECK (endpoint IN (
        'leagues', 'fixtures', 'standings', 'players/topscorers', 'players/topassists',
        'players/topyellowcards', 'players/topredcards'
    ));

GRANT SELECT ON lmuml.season_player_leaderboards TO "${runtime}";
GRANT SELECT, INSERT, DELETE ON lmuml.season_player_leaderboards TO "${importer}";
