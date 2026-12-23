package pl.lmuml.security;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import pl.lmuml.player.PlayerPrincipal;

@Repository
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PlayerDeviceSessions {
    static final Duration REMEMBER_FOR = Duration.ofDays(30);
    private final JdbcClient jdbc;
    private final Duration idleTimeout;

    PlayerDeviceSessions(DataSource source, @Value("${server.servlet.session.timeout:30m}") Duration idleTimeout) {
        this.jdbc = JdbcClient.create(source);
        this.idleTimeout = idleTimeout;
    }

    @Transactional
    public boolean start(PlayerPrincipal player, byte[] digest, boolean remember, byte[] previous) {
        if (previous != null) end(previous);
        jdbc.sql("DELETE FROM lmuml.player_device_sessions WHERE expires_at <= CURRENT_TIMESTAMP").update();
        return jdbc.sql("""
                INSERT INTO lmuml.player_device_sessions
                    (token_digest, player_id, credential_version, remembered, expires_at)
                SELECT :digest, id, credential_version, :remember, CURRENT_TIMESTAMP + make_interval(secs => :seconds)
                FROM lmuml.players WHERE id = :player AND credential_version = :version AND closed_at IS NULL
                FOR SHARE
                """)
                .param("digest", digest).param("player", player.id()).param("version", player.credentialVersion())
                .param("remember", remember).param("seconds", (remember ? REMEMBER_FOR : idleTimeout).toSeconds())
                .update() == 1;
    }

    Optional<PlayerPrincipal> resolve(byte[] digest) {
        // A remembered login has a fixed deadline. Only a normal login slides with player activity.
        return jdbc.sql("""
                WITH valid AS MATERIALIZED (
                    SELECT p.id, p.email, p.display_name, p.credential_version
                    FROM lmuml.player_device_sessions s JOIN lmuml.players p ON p.id = s.player_id
                    WHERE s.token_digest = :digest AND s.credential_version = p.credential_version
                      AND s.expires_at > statement_timestamp()
                ), touched AS (
                    UPDATE lmuml.player_device_sessions SET expires_at = GREATEST(expires_at,
                        statement_timestamp() + make_interval(secs => :seconds))
                    WHERE token_digest = :digest AND NOT remembered AND EXISTS (SELECT FROM valid)
                )
                SELECT * FROM valid
                """)
                .param("digest", digest).param("seconds", idleTimeout.toSeconds())
                .query((row, index) -> new PlayerPrincipal(row.getObject("id", UUID.class), row.getString("email"),
                        row.getString("display_name"), "", row.getLong("credential_version")))
                .optional();
    }

    void end(byte[] digest) {
        jdbc.sql("DELETE FROM lmuml.player_device_sessions WHERE token_digest = :digest")
                .param("digest", digest).update();
    }

    void endAll(UUID playerId) {
        jdbc.sql("DELETE FROM lmuml.player_device_sessions WHERE player_id = :player")
                .param("player", playerId).update();
    }
}
