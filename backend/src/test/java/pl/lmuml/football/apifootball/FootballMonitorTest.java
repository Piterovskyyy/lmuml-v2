package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.util.Collections;
import java.util.List;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FootballMonitorTest {
    @Test
    void overlappingKickoffsShareRequestsWithinEachBatch() {
        var first = Instant.parse("2026-03-22T18:45:00Z");
        assertThat(FootballMonitor.liveRequests(List.of())).isZero();
        assertThat(FootballMonitor.liveRequests(Collections.nCopies(18, first))).isEqualTo(120);
        assertThat(FootballMonitor.liveRequests(Collections.nCopies(21, first))).isEqualTo(240);
        assertThat(FootballMonitor.liveRequests(List.of(first, first.plusSeconds(3600)))).isEqualTo(180);
    }
}
