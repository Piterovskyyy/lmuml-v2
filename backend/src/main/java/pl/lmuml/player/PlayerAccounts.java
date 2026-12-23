package pl.lmuml.player;

import java.text.Normalizer;
import java.util.Locale;
import java.util.UUID;
import java.util.function.BooleanSupplier;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import static pl.lmuml.player.PlayerAccountInput.MAX_PASSWORD_LENGTH;
import static pl.lmuml.player.PlayerAccountInput.MIN_PASSWORD_LENGTH;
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

    void register(String normalizedEmail, String displayName, String password) {
        if (!validEmail(normalizedEmail)) {
            throw new InvalidRegistration("Podaj poprawny adres e-mail.");
        }
        String name = displayName == null ? "" : displayName.strip();
        int nameLength = name.codePointCount(0, name.length());
        if (nameLength < 2 || nameLength > 40 || name.codePoints().anyMatch(Character::isISOControl)
                || name.codePoints().anyMatch(c -> Character.getType(c) == Character.FORMAT)) {
            throw new InvalidRegistration("Podaj nazwę gracza od 2 do 40 znaków.");
        }
        if (!validNewPassword(password)) {
            throw new InvalidRegistration("Podaj hasło od %d do %d znaków."
                    .formatted(MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH));
        }

        name = Normalizer.normalize(name.replaceAll("(?U)\\s+", " ").strip(), Normalizer.Form.NFC);
        int normalizedLength = name.codePointCount(0, name.length());
        if (normalizedLength < 2 || normalizedLength > 40 || name.toLowerCase(Locale.ROOT).startsWith("usunięty gracz")) {
            throw new InvalidRegistration("Wybierz inną nazwę gracza.");
        }
        if (!store.create(UUID.randomUUID(), normalizedEmail, name, passwords.encode(password))) {
            throw new RegistrationConflict();
        }
    }

    PasswordChangeResult changePassword(UUID playerId, long credentialVersion, String currentPassword,
            String newPassword) {
        if (!validNewPassword(newPassword)) {
            return PasswordChangeResult.INVALID_NEW_PASSWORD;
        }
        return withPassword(playerId, credentialVersion, currentPassword,
                () -> store.changePassword(playerId, credentialVersion, passwords.encode(newPassword)));
    }

    PasswordChangeResult closeAccount(UUID playerId, long credentialVersion, String currentPassword) {
        return withPassword(playerId, credentialVersion, currentPassword,
                () -> store.closeAccount(playerId, credentialVersion));
    }

    private PasswordChangeResult withPassword(UUID playerId, long credentialVersion, String currentPassword,
            BooleanSupplier change) {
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

        return change.getAsBoolean() ? PasswordChangeResult.CHANGED : PasswordChangeResult.STALE_SESSION;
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

    static final class RegistrationConflict extends RuntimeException {}

    enum PasswordChangeResult { CHANGED, INVALID_NEW_PASSWORD, WRONG_CURRENT_PASSWORD, STALE_SESSION }
}
