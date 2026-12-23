ALTER TABLE lmuml.matches ADD COLUMN predictions_locked BOOLEAN NOT NULL DEFAULT FALSE;

-- A published pick becomes public at kickoff, even if nobody happens to open the round.
CREATE FUNCTION lmuml.predictions_visible(kickoff TIMESTAMPTZ, status TEXT, checked_at TIMESTAMPTZ)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT kickoff <= checked_at AND status IN (
        'NS', '1H', '2H', 'ET', 'P', 'LIVE', 'HT', 'BT', 'SUSP', 'INT',
        'FT', 'AET', 'PEN', 'ABD', 'AWD', 'WO'
    )
$$;

-- Remember the old deadline before the provider replaces it, including NS -> PST -> NS.
CREATE FUNCTION lmuml.retain_prediction_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.predictions_locked := OLD.predictions_locked;
    IF NOT OLD.predictions_locked
       AND lmuml.predictions_visible(OLD.kickoff_at, OLD.provider_status, clock_timestamp())
       AND EXISTS (
           SELECT 1 FROM lmuml.betting_round_matches rm
           JOIN lmuml.betting_round_groups g USING (season_id, group_key)
           JOIN lmuml.betting_rounds r ON r.id = g.betting_round_id
           WHERE rm.match_id = OLD.id AND r.published_at IS NOT NULL
       ) THEN
        NEW.predictions_locked := TRUE;
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER retain_prediction_lock
BEFORE UPDATE OF kickoff_at, provider_status, predictions_locked ON lmuml.matches
FOR EACH ROW EXECUTE FUNCTION lmuml.retain_prediction_lock();

REVOKE EXECUTE ON FUNCTION lmuml.predictions_visible, lmuml.retain_prediction_lock FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lmuml.predictions_visible TO "${runtime}", "${importer}";
