package pl.lmuml.player;

import java.util.EnumMap;
import java.util.List;

/** Counts per settled prediction, including the actual goals for the same sample. */
record PredictionAnalysis(List<Choice> choices, int oneGoalOff, int twoGoalsOff,
        long predictedGoals, long actualGoals, int correctHomeGoals, int correctAwayGoals) {

    enum Outcome {
        HOME, DRAW, AWAY;

        static Outcome of(int home, int away) {
            if (home == away) return DRAW;
            return home > away ? HOME : AWAY;
        }
    }

    record Choice(Outcome outcome, int homeWins, int draws, int awayWins) {
        Choice withResult(Outcome actual) {
            return switch (actual) {
                case HOME -> new Choice(outcome, homeWins + 1, draws, awayWins);
                case DRAW -> new Choice(outcome, homeWins, draws + 1, awayWins);
                case AWAY -> new Choice(outcome, homeWins, draws, awayWins + 1);
            };
        }
    }

    static final class Accumulator {
        private final EnumMap<Outcome, Choice> choices = new EnumMap<>(Outcome.class);
        private int oneGoalOff;
        private int twoGoalsOff;
        private long predictedGoals;
        private long actualGoals;
        private int correctHomeGoals;
        private int correctAwayGoals;

        Accumulator() {
            for (Outcome outcome : Outcome.values()) {
                choices.put(outcome, new Choice(outcome, 0, 0, 0));
            }
        }

        void accept(int home, int away, int actualHome, int actualAway) {
            var outcome = Outcome.of(home, away);
            choices.put(outcome, choices.get(outcome).withResult(Outcome.of(actualHome, actualAway)));
            long error = PredictionScoring.goalError(home, away, actualHome, actualAway);
            if (error == 1) oneGoalOff++;
            if (error == 2) twoGoalsOff++;
            if (home == actualHome) correctHomeGoals++;
            if (away == actualAway) correctAwayGoals++;
            predictedGoals += (long) home + away;
            actualGoals += (long) actualHome + actualAway;
        }

        PredictionAnalysis snapshot() {
            return new PredictionAnalysis(List.copyOf(choices.values()), oneGoalOff, twoGoalsOff,
                    predictedGoals, actualGoals, correctHomeGoals, correctAwayGoals);
        }
    }
}
