package pl.lmuml.player;

import java.util.UUID;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import static pl.lmuml.player.PlayerAccountInput.MAX_PASSWORD_LENGTH;
import static pl.lmuml.player.PlayerAccountInput.MIN_PASSWORD_LENGTH;
import static pl.lmuml.player.PlayerAccountInput.normalizeEmail;
import static pl.lmuml.player.PlayerAccountInput.passwordLength;
import static pl.lmuml.player.PlayerAccountInput.validEmail;
import static pl.lmuml.player.PlayerAccountInput.validNewPassword;

@Service
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public final class PlayerAccounts {

    private final PlayerAccountStore store;
    private final PasswordEncoder passwords;

    PlayerAccounts(PlayerAccountStore store, @Qualifier("playerPasswordEncoder") PasswordEncoder passwords) {
        this.store = store;
        this.passwords = passwords;
    }

    void register(String email, String displayName, String password) {
        String normalizedEmail = normalizeEmail(email);
        if (!validEmail(normalizedEmail)) {
            throw new InvalidRegistration("Podaj poprawny adres e-mail.");
        }
        String name = displayName == null ? "" : displayName.strip();
        int nameLength = name.codePointCount(0, name.length());
        if (nameLength < 2 || nameLength > 40 || name.codePoints().anyMatch(Character::isISOControl)) {
            throw new InvalidRegistration("Podaj nazwę gracza od 2 do 40 znaków.");
        }
        if (!validNewPassword(password)) {
            throw new InvalidRegistration("Podaj hasło od %d do %d znaków."
                    .formatted(MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH));
        }

        if (!store.create(UUID.randomUUID(), normalizedEmail, name, passwords.encode(password))) {
            throw new DuplicateEmail();
        }
    }

    public boolean isCurrentSession(UUID playerId, long credentialVersion) {
        return store.hasCredentialVersion(playerId, credentialVersion);
    }

    PasswordChangeResult changePassword(UUID playerId, long credentialVersion, String currentPassword,
            String newPassword) {
        if (!validNewPassword(newPassword)) {
            return PasswordChangeResult.INVALID_NEW_PASSWORD;
        }
        if (currentPassword == null || passwordLength(currentPassword) > MAX_PASSWORD_LENGTH) {
            return PasswordChangeResult.WRONG_CURRENT_PASSWORD;
        }

        var currentHash = store.findPasswordHash(playerId, credentialVersion);
        if (currentHash.isEmpty()) {
            return PasswordChangeResult.STALE_SESSION;
        }
        if (!passwords.matches(currentPassword, currentHash.get())) {
            return PasswordChangeResult.WRONG_CURRENT_PASSWORD;
        }

        // The update checks the same version so concurrent changes cannot both succeed.
        return store.changePassword(playerId, credentialVersion, passwords.encode(newPassword))
                ? PasswordChangeResult.CHANGED : PasswordChangeResult.STALE_SESSION;
    }

    boolean resetPassword(byte[] digest, String newPassword) {
        if (!validNewPassword(newPassword) || !store.hasActivePasswordReset(digest)) {
            return false;
        }
        // The update checks the token again after hashing, consumes it, and revokes sessions.
        return store.resetPassword(digest, passwords.encode(newPassword));
    }

    static final class InvalidRegistration extends RuntimeException {
        InvalidRegistration(String message) {
            super(message);
        }
    }

    static final class DuplicateEmail extends RuntimeException {}

    enum PasswordChangeResult { CHANGED, INVALID_NEW_PASSWORD, WRONG_CURRENT_PASSWORD, STALE_SESSION }
}
