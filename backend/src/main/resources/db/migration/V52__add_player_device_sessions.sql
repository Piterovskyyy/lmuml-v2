CREATE TABLE lmuml.player_device_sessions (
    token_digest BYTEA PRIMARY KEY CHECK (octet_length(token_digest) = 32),
    player_id UUID NOT NULL REFERENCES lmuml.players(id) ON DELETE CASCADE,
    credential_version BIGINT NOT NULL,
    remembered BOOLEAN NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX player_device_sessions_player_idx ON lmuml.player_device_sessions (player_id);
CREATE INDEX player_device_sessions_expiry_idx ON lmuml.player_device_sessions (expires_at);

GRANT SELECT, INSERT, DELETE, UPDATE (expires_at) ON lmuml.player_device_sessions TO "${runtime}";
