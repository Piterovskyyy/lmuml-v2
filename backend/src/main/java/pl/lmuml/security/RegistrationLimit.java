package pl.lmuml.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public final class RegistrationLimit {
    private final LoginAttemptWindow attempts;

    public RegistrationLimit(@Value("${lmuml.registration.address-limit:10}") int addressLimit) {
        attempts = new LoginAttemptWindow(System::nanoTime, addressLimit);
    }

    // Count successful registrations too. Do not let one address exhaust another's email quota.
    public long retryAfter(String address, String normalizedEmail) {
        try {
            attempts.reserve(ThrottledLogin.key(address + "/" + normalizedEmail), ThrottledLogin.key(address));
            return 0;
        } catch (LoginThrottledException limited) {
            return limited.retryAfterSeconds();
        }
    }
}
