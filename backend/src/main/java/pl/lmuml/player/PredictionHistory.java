package pl.lmuml.player;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import pl.lmuml.player.PredictionAnalysis.Outcome;
import pl.lmuml.player.PredictionLeaderboard.PlayerTotal;
import pl.lmuml.player.PredictionScoring.Settlement;

/** The private response includes only the viewer's picks and placements. */
record PredictionHistory(List<Standing> standings, List<Pick> picks) {

    record Standing(int round, int position, int players, long points) {}
    record Pick(UUID matchId, int round, int home, int away, int resultHome, int resultAway,
            long points, boolean correctOutcome,
            boolean exactScore, Consensus consensus) {}

    enum Consensus { WITH_MAJORITY, AGAINST_MAJORITY, SPLIT, TOO_FEW }

    private static final class Votes {
        private final EnumMap<Outcome, Integer> counts = new EnumMap<>(Outcome.class);
        private int total;

        void add(Outcome outcome) {
            counts.merge(outcome, 1, Integer::sum);
            total++;
        }

        Consensus compare(Outcome choice) {
            if (total < 3) return Consensus.TOO_FEW;
            for (var entry : counts.entrySet()) {
                if (entry.getValue() > total / 2) {
                    return choice == entry.getKey() ? Consensus.WITH_MAJORITY : Consensus.AGAINST_MAJORITY;
                }
            }
            return Consensus.SPLIT;
        }
    }

    private record OwnPick(UUID matchId, Instant kickoff, int round, int home, int away, int resultHome, int resultAway, Settlement result) {
        Pick summarize(Votes votes) {
            return new Pick(matchId, round, home, away, resultHome, resultAway, result.points(), result.correctOutcome(),
                    result.exactScore(), votes.compare(Outcome.of(home, away)));
        }
    }

    static final class Accumulator {
        private final UUID viewer;
        private final Map<UUID, PlayerTotal> table = new HashMap<>();
        private final Map<UUID, Votes> otherVotes = new HashMap<>();
        private final List<OwnPick> picks = new ArrayList<>();
        private final List<Standing> standings = new ArrayList<>();
        private int currentRound;

        Accumulator(UUID viewer) {
            this.viewer = viewer;
        }

        // Rows arrive in round order. Postponements can change the order of streaks, not the table.
        void add(int round, UUID matchId, Instant kickoff, UUID player, String displayName,
                int home, int away, int resultHome, int resultAway, Settlement result) {
            if (currentRound != round) {
                recordPosition();
                currentRound = round;
            }
            table.merge(player, PlayerTotal.from(player, displayName, result, 0), PlayerTotal::add);
            var votes = otherVotes.computeIfAbsent(matchId, ignored -> new Votes());
            if (player.equals(viewer)) {
                picks.add(new OwnPick(matchId, kickoff, round, home, away, resultHome, resultAway, result));
            } else {
                votes.add(Outcome.of(home, away));
            }
        }

        private void recordPosition() {
            if (!table.containsKey(viewer)) return;
            var placement = PredictionLeaderboard.rank(table.values(), PredictionLeaderboard.Sort.POINTS)
                    .stream().filter(row -> row.player().playerId().equals(viewer)).findFirst().orElseThrow();
            standings.add(new Standing(currentRound, placement.position(), table.size(), placement.player().points()));
        }

        PredictionHistory finish() {
            recordPosition();
            var chronological = picks.stream()
                    .sorted(Comparator.comparing(OwnPick::kickoff).thenComparing(OwnPick::matchId))
                    .map(pick -> pick.summarize(otherVotes.get(pick.matchId())))
                    .toList();
            return new PredictionHistory(List.copyOf(standings), chronological);
        }
    }
}
