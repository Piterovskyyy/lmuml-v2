package pl.lmuml.football.playerleaderboards;

import java.util.List;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import pl.lmuml.football.seasons.SeasonCode;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class SeasonPlayerLeaderboardsController {

    private final SeasonPlayerLeaderboardsQuery query;

    SeasonPlayerLeaderboardsController(SeasonPlayerLeaderboardsQuery query) {
        this.query = query;
    }

    @GetMapping("/api/v1/seasons/{seasonCode}/player-leaderboards")
    ResponseEntity<Response> bySeason(@PathVariable String seasonCode) {
        if (!SeasonCode.isValid(seasonCode)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid season code.");
        }
        var categories = query.findBySeasonCode(seasonCode).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "The requested season does not exist."));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Response(categories));
    }

    @ExceptionHandler({DataAccessResourceFailureException.class, QueryTimeoutException.class})
    ProblemDetail databaseUnavailable() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "Season player leaderboards are temporarily unavailable.");
    }

    @ExceptionHandler(DataAccessException.class)
    ProblemDetail databaseFailure() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR,
                "An unexpected error occurred while reading season player leaderboards.");
    }

    record Response(List<PlayerLeaderboard> categories) {}
}
