-- Run independently from the worker using psql -X -v ON_ERROR_STOP=1.
-- A successful observation advances provider_observed_at even if the score has not changed.
DO $check$
DECLARE stale_count integer;
BEGIN
    SELECT count(*) INTO stale_count
    FROM lmuml.matches m
    JOIN lmuml.active_season active ON active.season_id = m.season_id
    WHERE m.api_football_id IS NOT NULL
      AND m.kickoff_at BETWEEN statement_timestamp() - interval '4 hours'
                           AND statement_timestamp() - interval '5 minutes'
      AND m.provider_status IN ('NS', '1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT', 'SUSP')
      AND (m.provider_observed_at IS NULL
           OR m.provider_observed_at < statement_timestamp() - interval '5 minutes');
    IF stale_count > 0 THEN
        RAISE EXCEPTION 'Stale match feed: % active fixture(s) without a recent observation', stale_count;
    END IF;
END
$check$;
