package pl.lmuml.errors;

import jakarta.servlet.http.HttpServletRequest;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.HandlerMapping;

/** Answers for every controller when the database fails, and leaves a trace of it in the log. */
@RestControllerAdvice
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public final class DatabaseErrors {

    private static final Logger LOG = LoggerFactory.getLogger(DatabaseErrors.class);
    private static final String LOCK_TIMEOUT = "55P03";

    @ExceptionHandler({DataAccessException.class, CannotCreateTransactionException.class})
    ProblemDetail databaseFailure(RuntimeException failure, HttpServletRequest request) {
        var status = report(failure, request);
        return ProblemDetail.forStatusAndDetail(status, status == HttpStatus.SERVICE_UNAVAILABLE
                ? "Dane są chwilowo niedostępne. Spróbuj ponownie za chwilę."
                : "Nie udało się wykonać operacji.");
    }

    /** Logs the failure and says whether a later attempt can succeed (503) or the code needs a fix (500). */
    public static HttpStatus report(RuntimeException failure, HttpServletRequest request) {
        // The route pattern, because the address itself can name a player.
        var route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        var operation = request.getMethod() + " " + (route == null ? "(no route)" : route);
        return report(failure, operation);
    }

    public static HttpStatus report(RuntimeException failure, String operation) {
        if (isTemporary(failure)) {
            LOG.warn("Database unavailable during {} ({})", operation, FailureSummary.of(failure));
            return HttpStatus.SERVICE_UNAVAILABLE;
        }
        LOG.error("Database failure during {} ({})", operation, FailureSummary.of(failure));
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }

    private static boolean isTemporary(RuntimeException failure) {
        return failure instanceof DataAccessResourceFailureException
                || failure instanceof TransientDataAccessException
                || failure instanceof CannotCreateTransactionException
                // Spring does not know this PostgreSQL state and reports it like a broken query.
                || LOCK_TIMEOUT.equals(FailureSummary.sqlState(failure));
    }
}
