package pl.lmuml.player;

import java.util.Locale;
import java.util.regex.Pattern;

final class PlayerAccountInput {

    static final int MIN_PASSWORD_LENGTH = 8;
    static final int MAX_PASSWORD_LENGTH = 128;
    private static final String EMAIL_ATOM = "[a-z0-9!#$%&'*+/=?^_`{|}~-]+";
    private static final String DOMAIN_LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
    private static final Pattern EMAIL = Pattern.compile(
            EMAIL_ATOM + "(?:\\." + EMAIL_ATOM + ")*@" + DOMAIN_LABEL + "(?:\\." + DOMAIN_LABEL + ")+");

    private PlayerAccountInput() {}

    static String normalizeEmail(String email) {
        return email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
    }

    static boolean validEmail(String email) {
        return email.length() <= 254 && email.indexOf('@') <= 64 && EMAIL.matcher(email).matches();
    }

    static boolean validNewPassword(String password) {
        int length = passwordLength(password);
        return length >= MIN_PASSWORD_LENGTH && length <= MAX_PASSWORD_LENGTH && !password.isBlank();
    }

    static int passwordLength(String password) {
        return password == null ? 0 : password.codePointCount(0, password.length());
    }
}
