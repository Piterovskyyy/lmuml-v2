CREATE TABLE lmuml.football_coaches (
    api_football_id BIGINT PRIMARY KEY CHECK (api_football_id > 0),
    name TEXT CHECK (char_length(name) BETWEEN 1 AND 200),
    photo_url TEXT CHECK (char_length(photo_url) BETWEEN 1 AND 500),
    nationality TEXT CHECK (char_length(nationality) BETWEEN 1 AND 120),
    profile_captured_at TIMESTAMPTZ
);

INSERT INTO lmuml.football_coaches (api_football_id, name, photo_url, nationality, profile_captured_at)
SELECT coach_provider_id,
       (array_agg(name ORDER BY captured_at DESC, season_id, team_id))[1],
       (array_agg(photo_url ORDER BY captured_at DESC, season_id, team_id)
           FILTER (WHERE photo_url IS NOT NULL))[1],
       (array_agg(nationality ORDER BY captured_at DESC, season_id, team_id)
           FILTER (WHERE nationality IS NOT NULL))[1],
       max(captured_at)
FROM lmuml.season_team_coaches
GROUP BY coach_provider_id;

-- A club or season can have been removed after its coach's trophy list was imported.
INSERT INTO lmuml.football_coaches (api_football_id)
SELECT coach_provider_id FROM lmuml.coach_trophies
ON CONFLICT (api_football_id) DO NOTHING;

ALTER TABLE lmuml.season_team_coaches
    ADD CONSTRAINT season_team_coaches_football_coach
        FOREIGN KEY (coach_provider_id) REFERENCES lmuml.football_coaches (api_football_id),
    DROP COLUMN name,
    DROP COLUMN photo_url,
    DROP COLUMN nationality;

ALTER TABLE lmuml.coach_trophies
    ADD CONSTRAINT coach_trophies_football_coach
        FOREIGN KEY (coach_provider_id) REFERENCES lmuml.football_coaches (api_football_id);

-- Old match lineups have the match-day name, but no provider ID to link safely.
ALTER TABLE lmuml.match_lineups
    ADD COLUMN coach_provider_id BIGINT REFERENCES lmuml.football_coaches (api_football_id)
        DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX season_team_coaches_coach_idx ON lmuml.season_team_coaches (coach_provider_id);

GRANT SELECT ON lmuml.football_coaches TO "${runtime}";
GRANT SELECT, INSERT, UPDATE ON lmuml.football_coaches TO "${importer}";
