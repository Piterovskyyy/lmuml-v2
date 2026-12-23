-- Refuse ambiguous existing names rather than renaming users behind their backs.
CREATE UNIQUE INDEX players_display_name_unique ON lmuml.players
    (lower(normalize(regexp_replace(display_name, '[[:space:]]+', ' ', 'g'), NFC) COLLATE "unicode"));

ALTER TABLE lmuml.players
    ALTER COLUMN email DROP NOT NULL,
    ALTER COLUMN password_hash DROP NOT NULL,
    ADD COLUMN closed_at TIMESTAMPTZ,
    ADD CONSTRAINT players_account_state CHECK (
        (closed_at IS NULL AND email IS NOT NULL AND password_hash IS NOT NULL)
        OR (closed_at IS NOT NULL AND email IS NULL AND password_hash IS NULL
            AND password_reset_token_digest IS NULL AND password_reset_requested_at IS NULL)
    );

GRANT SELECT (closed_at) ON lmuml.players TO "${runtime}";

-- Grant only this transition. The application cannot freely rewrite identities or change history.
CREATE FUNCTION lmuml.close_player(account_id UUID, expected_version BIGINT) RETURNS BOOLEAN
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE lmuml.players
    SET email = NULL, password_hash = NULL, credential_version = credential_version + 1,
        password_reset_token_digest = NULL, password_reset_requested_at = NULL,
        display_name = 'Usunięty gracz · ' || left(gen_random_uuid()::text, 8),
        closed_at = clock_timestamp()
    WHERE id = account_id AND credential_version = expected_version AND closed_at IS NULL;
    IF NOT FOUND THEN RETURN FALSE; END IF;
    DELETE FROM lmuml.player_device_sessions WHERE player_id = account_id;
    DELETE FROM lmuml.prediction_changes WHERE player_id = account_id;
    RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION lmuml.close_player(UUID, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lmuml.close_player(UUID, BIGINT) TO "${runtime}";
