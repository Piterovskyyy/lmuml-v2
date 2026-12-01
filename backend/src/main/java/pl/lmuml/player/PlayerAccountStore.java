package pl.lmuml.player;

import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PlayerAccountStore {

    private static final String UPDATE_PASSWORD = """
            UPDATE lmuml.players
            SET password_hash = :hash, credential_version = credential_version + 1,
                password_reset_token_digest = NULL
            """;
    private static final String VALID_RESET = """
            password_reset_token_digest = :digest
            AND password_reset_requested_at > CURRENT_TIMESTAMP - INTERVAL '30 minutes'
            """;

    private final JdbcClient jdbc;

    PlayerAccountStore(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<Credentials> findCredentials(String email) {
        return jdbc.sql("""
                SELECT id, email, display_name, password_hash, credential_version
                FROM lmuml.players WHERE email = :email
                """)
                .param("email", email)
                .query((row, number) -> new Credentials(row.getObject("id", UUID.class), row.getString("email"),
                        row.getString("display_name"), row.getString("password_hash"), row.getLong("credential_version")))
                .optional();
    }

    boolean create(UUID id, String email, String displayName, String passwordHash) {
        return jdbc.sql("""
                INSERT INTO lmuml.players (id, email, display_name, password_hash)
                VALUES (:id, :email, :displayName, :passwordHash)
                ON CONFLICT (email) DO NOTHING
                """)
                .param("id", id)
                .param("email", email)
                .param("displayName", displayName)
                .param("passwordHash", passwordHash)
                .update() == 1;
    }

    boolean hasCredentialVersion(UUID id, long credentialVersion) {
        return jdbc.sql("""
                SELECT 1 FROM lmuml.players WHERE id = :id AND credential_version = :version
                """)
                .param("id", id)
                .param("version", credentialVersion)
                .query(Integer.class).optional().isPresent();
    }

    Optional<String> findPasswordHash(UUID id, long credentialVersion) {
        return jdbc.sql("""
                SELECT password_hash FROM lmuml.players WHERE id = :id AND credential_version = :version
                """)
                .param("id", id)
                .param("version", credentialVersion)
                .query(String.class).optional();
    }

    boolean changePassword(UUID id, long credentialVersion, String passwordHash) {
        return jdbc.sql(UPDATE_PASSWORD + "WHERE id = :id AND credential_version = :version")
                .param("hash", passwordHash)
                .param("id", id)
                .param("version", credentialVersion)
                .update() == 1;
    }

    boolean storePasswordReset(String email, byte[] digest) {
        return jdbc.sql("""
                UPDATE lmuml.players
                SET password_reset_token_digest = :digest, password_reset_requested_at = CURRENT_TIMESTAMP
                WHERE email = :email AND (password_reset_requested_at IS NULL
                    OR password_reset_requested_at <= CURRENT_TIMESTAMP - INTERVAL '1 minute')
                """)
                .param("email", email)
                .param("digest", digest)
                .update() == 1;
    }

    boolean hasActivePasswordReset(byte[] digest) {
        return jdbc.sql("SELECT EXISTS (SELECT 1 FROM lmuml.players WHERE " + VALID_RESET + ")")
                .param("digest", digest)
                .query(Boolean.class).single();
    }

    boolean resetPassword(byte[] digest, String passwordHash) {
        return jdbc.sql(UPDATE_PASSWORD + "WHERE " + VALID_RESET)
                .param("digest", digest)
                .param("hash", passwordHash)
                .update() == 1;
    }

    record Credentials(UUID id, String email, String displayName, String passwordHash, long credentialVersion) {
        @Override
        public String toString() {
            return "Credentials[redacted]";
        }
    }
}
