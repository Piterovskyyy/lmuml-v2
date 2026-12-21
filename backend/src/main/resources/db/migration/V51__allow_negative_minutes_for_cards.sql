-- Some fixture reports timestamp disciplinary cards before the match clock starts.
ALTER TABLE lmuml.match_events
    DROP CONSTRAINT match_events_minute_check,
    ADD CONSTRAINT match_events_minute_check CHECK (
        minute >= 0 OR (kind IN ('YELLOW_CARD', 'SECOND_YELLOW_CARD', 'RED_CARD') AND added_time IS NULL)
    );
