-- Only corrections to a settled 90-minute result affect previously awarded points.
ALTER TABLE lmuml.matches
    ADD COLUMN previous_fulltime_home INTEGER,
    ADD COLUMN previous_fulltime_away INTEGER,
    ADD COLUMN score_corrected_at TIMESTAMPTZ,
    ADD CONSTRAINT complete_score_correction CHECK (
        num_nonnulls(previous_fulltime_home, previous_fulltime_away, score_corrected_at) IN (0, 3)
    );

CREATE FUNCTION lmuml.retain_last_score_correction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.provider_status NOT IN ('FT', 'AET', 'PEN')
       OR NEW.fulltime_home IS NULL OR NEW.fulltime_away IS NULL
       OR (OLD.home_team_id, OLD.away_team_id) IS DISTINCT FROM (NEW.home_team_id, NEW.away_team_id) THEN
        NEW.previous_fulltime_home := NULL;
        NEW.previous_fulltime_away := NULL;
        NEW.score_corrected_at := NULL;
    ELSIF OLD.provider_status IN ('FT', 'AET', 'PEN')
       AND OLD.fulltime_home IS NOT NULL AND OLD.fulltime_away IS NOT NULL
       AND (OLD.fulltime_home, OLD.fulltime_away) IS DISTINCT FROM (NEW.fulltime_home, NEW.fulltime_away) THEN
        NEW.previous_fulltime_home := OLD.fulltime_home;
        NEW.previous_fulltime_away := OLD.fulltime_away;
        NEW.score_corrected_at := statement_timestamp();
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER retain_last_score_correction
    BEFORE UPDATE OF provider_status, fulltime_home, fulltime_away, home_team_id, away_team_id
    ON lmuml.matches FOR EACH ROW EXECUTE FUNCTION lmuml.retain_last_score_correction();
