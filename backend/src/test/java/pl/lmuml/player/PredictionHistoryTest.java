package pl.lmuml.player;

import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static pl.lmuml.player.PredictionHistory.Consensus.*;

class PredictionHistoryTest {
    private final UUID viewer = UUID.randomUUID();
    private final UUID rival = UUID.randomUUID();
    private final PredictionHistory.Accumulator history = new PredictionHistory.Accumulator(viewer);

    @Test
    void requiresThreeOtherPicksAndStrictMajorityWithoutViewer() {
        addMatch(1, 0, 0);
        addMatch(2, 0, 0, 2);
        addMatch(3, 0, 1, 2);
        addMatch(4, 2, 2, 1);
        addMatch(5, 2, 2, 0, 0);

        assertThat(history.finish().picks()).extracting(PredictionHistory.Pick::consensus)
                .containsExactly(TOO_FEW, AGAINST_MAJORITY, SPLIT, WITH_MAJORITY, SPLIT);
    }

    @Test
    void keepsTiesAndSkippedRoundsButUsesKickoffOrderForStreaks() {
        var postponed = UUID.randomUUID();
        var earlier = UUID.randomUUID();
        add(1, postponed, 30, viewer, 2);
        add(1, postponed, 30, rival, 2);
        add(2, UUID.randomUUID(), 10, rival, 2);
        add(3, earlier, 20, viewer, 2);

        var result = history.finish();
        assertThat(result.standings()).extracting(PredictionHistory.Standing::position)
                .containsExactly(1, 2, 1);
        assertThat(result.picks()).extracting(PredictionHistory.Pick::matchId)
                .containsExactly(earlier, postponed);
    }

    @Test
    void excludesRoundsBeforeFirstSettledPick() {
        add(1, UUID.randomUUID(), 1, rival, 2);
        add(2, UUID.randomUUID(), 2, viewer, 2);
        assertThat(history.finish().standings()).extracting(PredictionHistory.Standing::round)
                .containsExactly(2);
    }

    private void addMatch(int order, int... otherHomeGoals) {
        var match = UUID.randomUUID();
        add(1, match, order, viewer, 2);
        for (int goals : otherHomeGoals) add(1, match, order, UUID.randomUUID(), goals);
    }

    private void add(int round, UUID match, int time, UUID player, int home) {
        history.add(round, match, Instant.ofEpochSecond(time), player, player.toString(), home, 1, 2, 1,
                PredictionScoring.settle(home, 1, "FT", 2, 1).orElseThrow());
    }
}
