package pl.lmuml.player;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

import pl.lmuml.security.RegistrationLimit;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class PlayerRegistrationController {

    private final PlayerAccounts players;
    private final RegistrationLimit limit;

    PlayerRegistrationController(PlayerAccounts players, RegistrationLimit limit) {
        this.players = players;
        this.limit = limit;
    }

    @PostMapping(path = "/api/v1/player/register", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> register(@RequestBody RegistrationRequest request, HttpServletRequest http) {
        String email = PlayerAccountInput.normalizeEmail(text(request.email()));
        long retryAfter = limit.retryAfter(http.getRemoteAddr(), email);
        if (retryAfter > 0) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .header(HttpHeaders.RETRY_AFTER, Long.toString(retryAfter)).build();
        }
        JsonNode privacyNoticeRead = request.privacyNoticeRead();
        if (privacyNoticeRead == null || !privacyNoticeRead.isBoolean() || !privacyNoticeRead.asBoolean()) {
            throw new PlayerAccounts.InvalidRegistration("Potwierdź zapoznanie się z polityką prywatności.");
        }
        players.register(email, text(request.displayName()), text(request.password()));
        return ResponseEntity.status(HttpStatus.CREATED).build();
    }

    @ExceptionHandler(PlayerAccounts.InvalidRegistration.class)
    ProblemDetail invalidRegistration(PlayerAccounts.InvalidRegistration error) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, error.getMessage());
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail invalidRequest() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Sprawdź dane rejestracji i spróbuj ponownie.");
    }

    @ExceptionHandler(PlayerAccounts.RegistrationConflict.class)
    ProblemDetail registrationConflict() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Adres e-mail lub nazwa gracza są już zajęte.");
    }

    @ExceptionHandler({DataAccessResourceFailureException.class, TransientDataAccessException.class})
    ProblemDetail databaseUnavailable() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, "Rejestracja jest chwilowo niedostępna.");
    }

    @ExceptionHandler(DataAccessException.class)
    ProblemDetail databaseFailure() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, "Nie udało się utworzyć konta.");
    }

    private static String text(JsonNode node) {
        return node != null && node.isString() ? node.asString() : null;
    }

    record RegistrationRequest(JsonNode email, JsonNode displayName, JsonNode password, JsonNode privacyNoticeRead) {
        @Override
        public String toString() {
            return "RegistrationRequest[redacted]";
        }
    }
}
