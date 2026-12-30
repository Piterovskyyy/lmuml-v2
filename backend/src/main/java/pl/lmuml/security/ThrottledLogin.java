package pl.lmuml.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.authentication.WebAuthenticationDetails;
import pl.lmuml.errors.FailureSummary;

final class ThrottledLogin implements AuthenticationManager {

    private static final Logger LOG = LoggerFactory.getLogger(ThrottledLogin.class);

    private final AuthenticationManager delegate;
    private final LoginAttemptWindow attempts = new LoginAttemptWindow(System::nanoTime);

    ThrottledLogin(AuthenticationManager delegate) {
        this.delegate = delegate;
    }

    @Override
    public Authentication authenticate(Authentication authentication) {
        String login = authentication.getName().strip().toLowerCase(Locale.ROOT);
        String address = authentication.getDetails() instanceof WebAuthenticationDetails details
                ? details.getRemoteAddress() : "unknown";
        var attempt = attempts.reserve(key(login), key(address));
        boolean badCredentials = false;
        try {
            return delegate.authenticate(authentication);
        } catch (BadCredentialsException failure) {
            badCredentials = true;
            throw failure;
        } finally {
            if (!badCredentials) attempts.release(attempt);
        }
    }

    static void onFailure(HttpServletRequest request, HttpServletResponse response, AuthenticationException failure) {
        if (failure instanceof LoginThrottledException limited) {
            response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(limited.retryAfterSeconds()));
            response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        } else if (failure instanceof AuthenticationServiceException) {
            LOG.warn("Login unavailable ({})", FailureSummary.of(failure));
            response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
        } else {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        }
    }

    // Keep bounded keys in the window, without retaining raw login names or client addresses.
    static String key(String value) {
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }
}
