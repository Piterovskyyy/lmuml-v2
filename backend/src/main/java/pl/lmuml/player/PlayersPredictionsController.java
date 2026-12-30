package pl.lmuml.player;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class PlayersPredictionsController {

    private final PlayersPredictionsQuery query;

    PlayersPredictionsController(PlayersPredictionsQuery query) {
        this.query = query;
    }

    @GetMapping("/api/v1/player/betting-rounds/{roundId}/players-predictions")
    ResponseEntity<PlayersPredictionsQuery.ReadResult> find(@AuthenticationPrincipal PlayerPrincipal player,
            @PathVariable UUID roundId) {
        var result = query.find(roundId, player == null ? null : player.id()).orElseThrow(() ->
                new ErrorResponseException(HttpStatus.NOT_FOUND,
                        ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "Nie znaleziono opublikowanej rundy."), null));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }

    @ExceptionHandler(ErrorResponseException.class)
    ProblemDetail requestError(ErrorResponseException error) {
        return error.getBody();
    }
}
