package pl.lmuml.player;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

import static pl.lmuml.player.PlayerPredictionsStore.*;

@RestController
@RequestMapping("/api/v1/player/betting-rounds/{roundId}/predictions")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class PlayerPredictionsController {

    private static final int MAX_BATCH_SIZE = 256;
    private static final Pattern UUID_PATTERN = Pattern.compile(
            "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    private final PlayerPredictionsStore store;
    private final PredictionChanges changes;

    PlayerPredictionsController(PlayerPredictionsStore store, PredictionChanges changes) {
        this.store = store;
        this.changes = changes;
    }

    @GetMapping("/history")
    List<PredictionChanges.Change> history(@AuthenticationPrincipal PlayerPrincipal player, @PathVariable UUID roundId,
            @RequestHeader("X-Expected-Player") UUID expectedPlayer) {
        if (!player.id().equals(expectedPlayer)) {
            throw requestError(HttpStatus.CONFLICT, "Zmieniono konto gracza. Odśwież sesję.");
        }
        return changes.forPlayer(player.id(), roundId);
    }

    @GetMapping
    ReadResult find(@AuthenticationPrincipal PlayerPrincipal player, @PathVariable UUID roundId,
            @RequestHeader(name = "X-Expected-Player", required = false) UUID expectedPlayer) {
        // A tab can still hold the previous player's drafts after the session cookie changes.
        if (expectedPlayer != null && !player.id().equals(expectedPlayer)) {
            throw requestError(HttpStatus.CONFLICT, "Zmieniono konto gracza. Odśwież sesję.");
        }
        return store.find(player.id(), roundId).orElseThrow(PlayerPredictionsController::roundNotFound);
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    SaveResult save(@AuthenticationPrincipal PlayerPrincipal player, @PathVariable UUID roundId,
            @RequestBody JsonNode body) {
        List<SubmittedPrediction> predictions = parsePredictions(body.path("predictions"));
        return store.save(player.id(), roundId, predictions).orElseThrow(PlayerPredictionsController::roundNotFound);
    }

    @PostMapping(path = "/withdrawals", consumes = MediaType.APPLICATION_JSON_VALUE)
    WithdrawBatchResult withdrawBatch(@AuthenticationPrincipal PlayerPrincipal player, @PathVariable UUID roundId,
            @RequestBody JsonNode body) {
        JsonNode values = body.path("withdrawals");
        if (!values.isArray() || values.isEmpty() || values.size() > MAX_BATCH_SIZE) {
            throw requestError(HttpStatus.BAD_REQUEST, "Wskaż od 1 do %d meczów.".formatted(MAX_BATCH_SIZE));
        }
        var unique = new HashSet<UUID>();
        var matches = new ArrayList<Withdrawal>(values.size());
        for (JsonNode value : values) {
            UUID id = matchId(value.path("matchId"));
            if (!unique.add(id)) {
                throw requestError(HttpStatus.BAD_REQUEST, "Wskaż każdy mecz tylko raz.");
            }
            matches.add(new Withdrawal(id, revision(value.path("expectedRevision"))));
        }
        return store.withdrawBatch(player.id(), roundId, matches)
                .orElseThrow(PlayerPredictionsController::roundNotFound);
    }

    @DeleteMapping("/{matchId}")
    WithdrawResult withdraw(@AuthenticationPrincipal PlayerPrincipal player, @PathVariable UUID roundId,
            @PathVariable UUID matchId, @RequestParam UUID expectedRevision) {
        return store.withdraw(player.id(), roundId, new Withdrawal(matchId, expectedRevision))
                .orElseThrow(PlayerPredictionsController::roundNotFound);
    }

    private static List<SubmittedPrediction> parsePredictions(JsonNode values) {
        if (!values.isArray() || values.isEmpty() || values.size() > MAX_BATCH_SIZE) {
            throw requestError(HttpStatus.BAD_REQUEST, "Podaj od 1 do %d typów.".formatted(MAX_BATCH_SIZE));
        }
        var ids = new HashSet<UUID>();
        var predictions = new ArrayList<SubmittedPrediction>(values.size());
        for (JsonNode value : values) {
            UUID id = matchId(value.path("matchId"));
            if (!ids.add(id)) {
                throw requestError(HttpStatus.BAD_REQUEST, "Podaj tylko jeden typ dla każdego meczu.");
            }
            int homeGoals = goals(value.path("homeGoals"));
            int awayGoals = goals(value.path("awayGoals"));
            UUID homeTeamId = teamId(value.path("homeTeamId"));
            UUID awayTeamId = teamId(value.path("awayTeamId"));
            if (homeTeamId.equals(awayTeamId)) {
                throw requestError(HttpStatus.BAD_REQUEST, "Wskaż dwie różne drużyny.");
            }
            JsonNode expected = value.path("expectedRevision");
            predictions.add(new SubmittedPrediction(id, homeTeamId, awayTeamId, homeGoals, awayGoals,
                    expected.isNull() ? null : revision(expected)));
        }
        return predictions;
    }

    private static UUID matchId(JsonNode value) {
        return identifier(value, "Podaj poprawny identyfikator meczu.");
    }

    private static UUID teamId(JsonNode value) {
        return identifier(value, "Podaj poprawne identyfikatory obu drużyn.");
    }

    private static UUID revision(JsonNode value) {
        return identifier(value, "Odśwież typy, aby uzyskać aktualną wersję zapisu.");
    }

    private static UUID identifier(JsonNode value, String message) {
        if (!value.isString() || !UUID_PATTERN.matcher(value.asString()).matches()) {
            throw requestError(HttpStatus.BAD_REQUEST, message);
        }
        return UUID.fromString(value.asString());
    }

    private static int goals(JsonNode value) {
        if (value.isIntegralNumber() && value.canConvertToLong()) {
            long goals = value.asLong();
            if (goals >= 0 && goals <= 99) return (int) goals;
        }
        throw requestError(HttpStatus.BAD_REQUEST, "Podaj liczbę goli od 0 do 99 dla obu drużyn.");
    }

    @ExceptionHandler(ErrorResponseException.class)
    ProblemDetail requestError(ErrorResponseException error) {
        return error.getBody();
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail invalidRequest() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Sprawdź format zapisanych typów.");
    }

    @ExceptionHandler({DataAccessResourceFailureException.class, TransientDataAccessException.class,
            CannotCreateTransactionException.class})
    ProblemDetail databaseUnavailable() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, "Typy są chwilowo niedostępne.");
    }

    @ExceptionHandler(DataAccessException.class)
    ProblemDetail databaseFailure() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, "Nie udało się obsłużyć typów.");
    }

    private static ErrorResponseException roundNotFound() {
        return requestError(HttpStatus.NOT_FOUND, "Nie znaleziono opublikowanej kolejki.");
    }

    private static ErrorResponseException requestError(HttpStatus status, String detail) {
        return new ErrorResponseException(status, ProblemDetail.forStatusAndDetail(status, detail), null);
    }
}
