package pl.lmuml.football.playerleaderboards;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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
    ResponseEntity<SeasonPlayerLeaderboardsQuery.Report> bySeason(@PathVariable String seasonCode) {
        if (!SeasonCode.isValid(seasonCode)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid season code.");
        }
        var report = query.findBySeasonCode(seasonCode).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "The requested season does not exist."));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(report);
    }
}
