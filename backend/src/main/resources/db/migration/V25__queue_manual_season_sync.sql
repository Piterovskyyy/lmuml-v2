CREATE TABLE lmuml.manual_season_sync_requests (
    season_id UUID NOT NULL REFERENCES lmuml.seasons (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('RESULTS', 'STANDINGS')),
    request_id UUID NOT NULL UNIQUE,
    requested_at TIMESTAMPTZ NOT NULL,
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    state TEXT NOT NULL CHECK (state IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'LIMITED')),
    PRIMARY KEY (season_id, kind),
    CHECK (started_at IS NULL OR started_at >= requested_at),
    CHECK (finished_at IS NULL OR finished_at >= COALESCE(started_at, requested_at)),
    CHECK (CASE state
        WHEN 'QUEUED' THEN started_at IS NULL AND finished_at IS NULL
        WHEN 'RUNNING' THEN started_at IS NOT NULL AND finished_at IS NULL
        WHEN 'SUCCEEDED' THEN started_at IS NOT NULL AND finished_at IS NOT NULL
        ELSE finished_at IS NOT NULL
    END)
);

CREATE TABLE lmuml.manual_season_sync_budget (
    singleton BOOLEAN PRIMARY KEY CHECK (singleton),
    worker_seen_at TIMESTAMPTZ,
    last_started_at TIMESTAMPTZ,
    utc_day DATE,
    requests_used INTEGER NOT NULL DEFAULT 0 CHECK (requests_used BETWEEN 0 AND 4)
);

INSERT INTO lmuml.manual_season_sync_budget (singleton) VALUES (TRUE);

GRANT SELECT ON lmuml.manual_season_sync_budget TO "${runtime}", "${importer}";
GRANT UPDATE (worker_seen_at, last_started_at, utc_day, requests_used) ON lmuml.manual_season_sync_budget TO "${importer}";
GRANT SELECT ON lmuml.manual_season_sync_requests TO "${runtime}", "${importer}";
GRANT INSERT, UPDATE (request_id, requested_at, started_at, finished_at, state)
    ON lmuml.manual_season_sync_requests TO "${runtime}";
GRANT UPDATE (started_at, finished_at, state) ON lmuml.manual_season_sync_requests TO "${importer}";
