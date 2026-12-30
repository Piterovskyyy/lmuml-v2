package pl.lmuml.player;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import pl.lmuml.football.seasons.SeasonCode;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class PredictionStatisticsController {

    private final PredictionStatisticsQuery query;
    private final RoundRecapQuery recaps;

    PredictionStatisticsController(PredictionStatisticsQuery query, RoundRecapQuery recaps) {
        this.query = query;
        this.recaps = recaps;
    }

    @GetMapping("/api/v1/seasons/{seasonCode}/prediction-statistics")
    ResponseEntity<PredictionStatisticsQuery.PublicStatistics> publicStatistics(@PathVariable String seasonCode) {
        validateSeasonCode(seasonCode);
        var statistics = query.findPublic(seasonCode).orElseThrow(PredictionStatisticsController::seasonNotFound);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(statistics);
    }

    @GetMapping("/api/v1/seasons/{seasonCode}/round-recap")
    ResponseEntity<RoundRecapQuery.Response> roundRecap(@AuthenticationPrincipal PlayerPrincipal player,
            @PathVariable String seasonCode) {
        validateSeasonCode(seasonCode);
        var recap = recaps.find(seasonCode, player == null ? null : player.id())
                .orElseThrow(PredictionStatisticsController::seasonNotFound);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).varyBy(HttpHeaders.COOKIE).body(recap);
    }

    @GetMapping("/api/v1/player/seasons/{seasonCode}/statistics")
    ResponseEntity<PredictionStatisticsQuery.PersonalStatistics> personalStatistics(
            @AuthenticationPrincipal PlayerPrincipal player, @PathVariable String seasonCode) {
        validateSeasonCode(seasonCode);
        var statistics = query.findPersonal(seasonCode, player.id())
                .orElseThrow(PredictionStatisticsController::seasonNotFound);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(statistics);
    }

    @ExceptionHandler(ErrorResponseException.class)
    ProblemDetail requestError(ErrorResponseException error) {
        return error.getBody();
    }

    private static void validateSeasonCode(String seasonCode) {
        if (!SeasonCode.isValid(seasonCode)) {
            throw new ErrorResponseException(HttpStatus.BAD_REQUEST,
                    ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Podaj poprawny kod sezonu."), null);
        }
    }

    private static ErrorResponseException seasonNotFound() {
        return new ErrorResponseException(HttpStatus.NOT_FOUND,
                ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "Nie znaleziono sezonu."), null);
    }
}
