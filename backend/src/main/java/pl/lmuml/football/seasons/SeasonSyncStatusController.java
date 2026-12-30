package pl.lmuml.football.seasons;

import java.time.Instant;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import pl.lmuml.football.apifootball.FootballMonitor;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class SeasonSyncStatusController {

    private final SeasonSyncStatusStore store;
    private final ManualSeasonSyncStore manual;
    private final FootballMonitor monitor;

    SeasonSyncStatusController(DataSource dataSource, PlatformTransactionManager transactions) {
        store = new SeasonSyncStatusStore(dataSource);
        manual = new ManualSeasonSyncStore(dataSource, transactions);
        monitor = new FootballMonitor(dataSource);
    }

    @GetMapping("/api/admin/seasons/{seasonCode}/sync-status")
    ResponseEntity<SyncStatus> status(@PathVariable String seasonCode) {
        var status = seasonStatus(seasonCode);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new SyncStatus(status.lastSuccessfulAt(), status.lastAttempt(), status.staleFixtures(),
                        monitor.skippedFixtures(seasonCode),
                        manual.status(seasonCode),
                        monitor.read(seasonCode)));
    }

    @PostMapping("/api/admin/seasons/{seasonCode}/sync-status/{kind}")
    ResponseEntity<Void> synchronize(@PathVariable String seasonCode, @PathVariable ManualSeasonSyncStore.Kind kind) {
        seasonStatus(seasonCode);
        if (!manual.status(seasonCode).available()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Ręczna synchronizacja jest niedostępna.");
        }
        if (!manual.enqueue(seasonCode, kind)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Synchronizacja jest już w kolejce lub trwa.");
        }
        return ResponseEntity.accepted().cacheControl(CacheControl.noStore()).build();
    }

    private SeasonSyncStatusStore.Status seasonStatus(String seasonCode) {
        return store.find(seasonCode).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Nie znaleziono sezonu w katalogu."));
    }

    @ExceptionHandler({DataAccessResourceFailureException.class, TransientDataAccessException.class})
    ProblemDetail databaseUnavailable() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "Stan synchronizacji jest chwilowo niedostępny.");
    }

    @ExceptionHandler(DataAccessException.class)
    ProblemDetail databaseFailure() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR,
                "Nie udało się odczytać stanu synchronizacji.");
    }

    record SyncStatus(Instant lastSuccessfulAt, SeasonSyncStatusStore.Attempt lastAttempt, int staleFixtures,
            FootballMonitor.SkippedFixtures skippedFixtures, ManualSeasonSyncStore.Status manual,
            FootballMonitor.Report monitor) {}
}
