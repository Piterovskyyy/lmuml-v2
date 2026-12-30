package pl.lmuml.security;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.dao.DataAccessException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfAuthenticationStrategy;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.WebUtils;
import pl.lmuml.errors.DatabaseErrors;
import pl.lmuml.player.PlayerPrincipal;

/** The servlet session binds CSRF to a device. PostgreSQL decides whether that login is still valid. */
final class PlayerDeviceFilter extends OncePerRequestFilter {
    static final String COOKIE = "LMUML_PLAYER";
    private static final String BINDING = "LMUML_PLAYER_DEVICE_DIGEST";
    private static final SecureRandom RANDOM = new SecureRandom();
    private final PlayerDeviceSessions sessions;
    private final CsrfTokenRepository csrf;
    private final boolean secure;

    PlayerDeviceFilter(PlayerDeviceSessions sessions, CsrfTokenRepository csrf, boolean secure) {
        this.sessions = sessions;
        this.csrf = csrf;
        this.secure = secure;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        try {
            authenticate(request, response);
        } catch (DataAccessException failure) {
            DatabaseErrors.report(failure, "the player session check");
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
            return;
        }
        chain.doFilter(request, response);
    }

    private void authenticate(HttpServletRequest request, HttpServletResponse response) {
        var bound = binding(request);
        var digest = bound != null ? bound : cookieDigest(request);
        if (digest == null) return;
        // A fresh servlet session must obtain its own CSRF token before making any changes.
        if (bound == null && !"GET".equals(request.getMethod())) return;
        var player = sessions.resolve(digest).orElse(null);
        if (player == null) {
            if (bound != null) {
                request.getSession().removeAttribute(BINDING);
                csrf.saveToken(null, request, response);
            }
            writeCookie(request, response, "", 0);
            return;
        }
        var auth = UsernamePasswordAuthenticationToken.authenticated(player, null, player.getAuthorities());
        auth.eraseCredentials();
        if (bound == null) {
            if (request.getSession(false) != null) request.changeSessionId();
            request.getSession().setAttribute(BINDING, digest);
            new CsrfAuthenticationStrategy(csrf).onAuthentication(auth, request, response);
        }
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);
    }

    void loggedIn(HttpServletRequest request, HttpServletResponse response, Authentication authentication) {
        boolean remember = "true".equals(request.getParameter("rememberMe"));
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        byte[] digest = digest(token);
        byte[] previous = binding(request);
        if (!sessions.start((PlayerPrincipal) authentication.getPrincipal(), digest, remember,
                previous != null ? previous : cookieDigest(request))) {
            SecurityContextHolder.clearContext();
            var session = request.getSession(false);
            if (session != null) session.invalidate();
            writeCookie(request, response, "", 0);
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            return;
        }
        request.getSession().setAttribute(BINDING, digest);
        writeCookie(request, response, token, remember ? (int) PlayerDeviceSessions.REMEMBER_FOR.toSeconds() : -1);
        response.setStatus(HttpServletResponse.SC_NO_CONTENT);
    }

    void logOut(HttpServletRequest request, HttpServletResponse response, Authentication auth, boolean everywhere) {
        if (everywhere && auth != null && auth.getPrincipal() instanceof PlayerPrincipal player) {
            sessions.endAll(player.id());
        } else {
            byte[] bound = binding(request);
            byte[] current = bound != null ? bound : cookieDigest(request);
            if (current != null) sessions.end(current);
        }
        if (request.getSession(false) != null) request.getSession().removeAttribute(BINDING);
        writeCookie(request, response, "", 0);
    }

    private static byte[] binding(HttpServletRequest request) {
        var session = request.getSession(false);
        return session == null ? null : (byte[]) session.getAttribute(BINDING);
    }

    private static byte[] cookieDigest(HttpServletRequest request) {
        var cookie = WebUtils.getCookie(request, COOKIE);
        if (cookie == null || !cookie.getValue().matches("[A-Za-z0-9_-]{43}")) return null;
        return digest(cookie.getValue());
    }

    private static byte[] digest(String token) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private void writeCookie(HttpServletRequest request, HttpServletResponse response, String value, int age) {
        var cookie = new Cookie(COOKIE, value);
        cookie.setHttpOnly(true);
        cookie.setSecure(secure || request.isSecure());
        cookie.setAttribute("SameSite", "Lax");
        cookie.setPath("/api/v1");
        cookie.setMaxAge(age);
        response.addCookie(cookie);
    }
}
