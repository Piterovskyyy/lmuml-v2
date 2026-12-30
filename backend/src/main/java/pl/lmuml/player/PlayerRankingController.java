package pl.lmuml.player;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import pl.lmuml.football.seasons.SeasonCode;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class PlayerRankingController {

    private final PlayerRankingQuery query;

    PlayerRankingController(PlayerRankingQuery query) {
        this.query = query;
    }

    @GetMapping("/api/v1/player/seasons/{seasonCode}/ranking")
    PlayerRankingQuery.Ranking ranking(@AuthenticationPrincipal PlayerPrincipal player, @PathVariable String seasonCode,
            @RequestParam(required = false) UUID roundId,
            @RequestParam(required = false) UUID throughRoundId,
            @RequestParam(defaultValue = "POINTS") PredictionLeaderboard.Sort sort) {
        return readRanking(seasonCode, roundId, throughRoundId, player == null ? null : player.id(), sort);
    }

    @GetMapping("/api/admin/seasons/{seasonCode}/ranking")
    PlayerRankingQuery.Ranking adminRanking(@PathVariable String seasonCode, @RequestParam(required = false) UUID roundId,
            @RequestParam(required = false) UUID throughRoundId,
            @RequestParam(defaultValue = "POINTS") PredictionLeaderboard.Sort sort) {
        return readRanking(seasonCode, roundId, throughRoundId, null, sort);
    }

    private PlayerRankingQuery.Ranking readRanking(String seasonCode, UUID roundId, UUID throughRoundId,
            UUID currentPlayerId, PredictionLeaderboard.Sort sort) {
        if (!SeasonCode.isValid(seasonCode)) {
            throw requestError(HttpStatus.BAD_REQUEST, "Podaj poprawny kod sezonu.");
        }
        if (roundId != null && throughRoundId != null) {
            throw requestError(HttpStatus.BAD_REQUEST, "Wybierz jeden zakres rankingu.");
        }
        return query.find(seasonCode, roundId, throughRoundId, currentPlayerId, sort).orElseThrow(() ->
                requestError(HttpStatus.NOT_FOUND, "Nie znaleziono sezonu lub opublikowanej kolejki."));
    }

    @ExceptionHandler(ErrorResponseException.class)
    ProblemDetail requestError(ErrorResponseException error) {
        return error.getBody();
    }

    private static ErrorResponseException requestError(HttpStatus status, String detail) {
        return new ErrorResponseException(status, ProblemDetail.forStatusAndDetail(status, detail), null);
    }
}
