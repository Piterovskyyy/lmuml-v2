package pl.lmuml.player;

import java.util.List;
import java.util.Optional;

final class PredictionScoring {

    static final List<String> SETTLED_STATUS_CODES = List.of("FT", "AET", "PEN");
    private static final List<String> LIVE_REGULATION_STATUS_CODES = List.of("1H", "HT", "2H");

    private PredictionScoring() {}

    static Optional<Settlement> settle(int predictedHome, int predictedAway, String status,
            Integer actualHome, Integer actualAway) {
        if (actualHome == null || actualAway == null || status == null || !SETTLED_STATUS_CODES.contains(status)) {
            return Optional.empty();
        }
        return Optional.of(settlement(predictedHome, predictedAway, actualHome, actualAway));
    }

    static long points(int predictedHome, int predictedAway, long actualHome, long actualAway) {
        return settlement(predictedHome, predictedAway, actualHome, actualAway).points();
    }

    static Optional<Long> provisionalPoints(int predictedHome, int predictedAway, String status,
            Integer liveHome, Integer liveAway, Integer regulationHome, Integer regulationAway) {
        return provisionalSettlement(predictedHome, predictedAway, status, liveHome, liveAway,
                regulationHome, regulationAway).map(Settlement::points);
    }

    static Optional<Settlement> provisionalSettlement(int predictedHome, int predictedAway, String status,
            Integer liveHome, Integer liveAway, Integer regulationHome, Integer regulationAway) {
        if (isLiveRegulation(status)) return settlementIfKnown(predictedHome, predictedAway, liveHome, liveAway);
        return switch (status) {
            case "LIVE" -> settlementIfKnown(predictedHome, predictedAway, liveHome, liveAway);
            case "ET", "BT", "P" -> settlementIfKnown(predictedHome, predictedAway, regulationHome, regulationAway);
            case null, default -> Optional.empty();
        };
    }

    static Optional<NextGoal> nextGoal(int predictedHome, int predictedAway, String status,
            Integer liveHome, Integer liveAway) {
        return settleNextGoal(predictedHome, predictedAway, status, liveHome, liveAway)
                .map(goal -> new NextGoal(liveHome, liveAway, goal.home().points(), goal.away().points()));
    }

    static Optional<NextGoalSettlements> settleNextGoal(int predictedHome, int predictedAway, String status,
            Integer liveHome, Integer liveAway) {
        if (!isLiveRegulation(status) || liveHome == null || liveAway == null) return Optional.empty();
        return Optional.of(new NextGoalSettlements(
                settlement(predictedHome, predictedAway, liveHome + 1L, liveAway),
                settlement(predictedHome, predictedAway, liveHome, liveAway + 1L)));
    }

    private static boolean isLiveRegulation(String status) {
        return status != null && LIVE_REGULATION_STATUS_CODES.contains(status);
    }

    private static Optional<Settlement> settlementIfKnown(int predictedHome, int predictedAway,
            Integer actualHome, Integer actualAway) {
        return actualHome == null || actualAway == null
                ? Optional.empty()
                : Optional.of(settlement(predictedHome, predictedAway, actualHome, actualAway));
    }

    private static Settlement settlement(int predictedHome, int predictedAway, long actualHome, long actualAway) {
        boolean correctOutcome = Integer.compare(predictedHome, predictedAway)
                == Long.compare(actualHome, actualAway);
        boolean exactScore = predictedHome == actualHome && predictedAway == actualAway;
        int base = correctOutcome ? 10 : 5;
        long error = goalError(predictedHome, predictedAway, actualHome, actualAway);
        return new Settlement(base - error, exactScore, correctOutcome);
    }

    static long goalError(int predictedHome, int predictedAway, long actualHome, long actualAway) {
        return Math.abs(predictedHome - actualHome) + Math.abs(predictedAway - actualAway);
    }

    record Settlement(long points, boolean exactScore, boolean correctOutcome) {}
    /** The same prediction after one more goal for either team. */
    record NextGoalSettlements(Settlement home, Settlement away) {}
    record NextGoal(int homeGoals, int awayGoals, long homePoints, long awayPoints) {}
}
