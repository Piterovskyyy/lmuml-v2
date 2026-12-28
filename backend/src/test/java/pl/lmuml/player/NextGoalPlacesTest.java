package pl.lmuml.player;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import pl.lmuml.player.NextGoalPlaces.Outlook;
import pl.lmuml.player.NextGoalPlaces.Place;
import pl.lmuml.player.PredictionLeaderboard.PlayerTotal;
import pl.lmuml.player.PredictionLeaderboard.Sort;

import static org.assertj.core.api.Assertions.assertThat;

class NextGoalPlacesTest {

    private static final UUID MATCH = new UUID(1, 1);
    private static final UUID OTHER_MATCH = new UUID(1, 2);
    private static final UUID ADA = new UUID(2, 1);
    private static final UUID BORYS = new UUID(2, 2);

    private final NextGoalPlaces goals = new NextGoalPlaces();
    private final Map<UUID, PlayerTotal> projected = new HashMap<>();

    @Test
    void countsWhatTheGoalGivesToEveryone() {
        settled(ADA, 1, 20);
        settled(BORYS, 0, 21);
        predict(MATCH, ADA, 1, 0, 0, 0);
        predict(MATCH, BORYS, 0, 0, 0, 0);

        // Ada 4 and Borys 10 at 0:0. A home goal turns them into 10 and 4, an away goal into 3 and 4.
        assertThat(goals.placesOf(ADA, projected, Sort.POINTS))
                .containsExactly(new Outlook(MATCH, 0, 0, new Place(1, 30), new Place(2, 23)));
        assertThat(projected.get(ADA).points()).isEqualTo(24);
    }

    @Test
    void movesAPlayerWhoDidNotPredictTheMatch() {
        settled(ADA, 0, 20);
        settled(BORYS, 0, 15);
        predict(MATCH, BORYS, 2, 0, 1, 0);

        assertThat(goals.placesOf(ADA, projected, Sort.POINTS))
                .containsExactly(new Outlook(MATCH, 1, 0, new Place(2, 20), new Place(1, 20)));
    }

    @Test
    void breaksATieWithTheExactScoreTheGoalCreates() {
        settled(ADA, 0, 10);
        settled(BORYS, 1, 20);
        predict(MATCH, ADA, 1, 0, 0, 0);

        // Both have 20 points and one exact score after the home goal.
        assertThat(goals.placesOf(ADA, projected, Sort.POINTS))
                .containsExactly(new Outlook(MATCH, 0, 0, new Place(1, 20), new Place(2, 13)));
    }

    @Test
    void changesOneMatchAtATime() {
        settled(ADA, 0, 0);
        predict(MATCH, ADA, 1, 0, 0, 0);
        predict(OTHER_MATCH, ADA, 0, 1, 0, 0);

        assertThat(goals.placesOf(ADA, projected, Sort.POINTS)).containsExactly(
                new Outlook(MATCH, 0, 0, new Place(1, 14), new Place(1, 7)),
                new Outlook(OTHER_MATCH, 0, 0, new Place(1, 7), new Place(1, 14)));
    }

    @Test
    void hasNoAnswerForVisitorsAndPlayersOutsideTheRanking() {
        settled(BORYS, 0, 5);
        predict(MATCH, BORYS, 1, 0, 0, 0);

        assertThat(goals.placesOf(null, projected, Sort.POINTS)).isEmpty();
        assertThat(goals.placesOf(ADA, projected, Sort.POINTS)).isEmpty();
    }

    private void settled(UUID player, int exactScores, long points) {
        projected.put(player, new PlayerTotal(player, player.toString(), points, exactScores, 0, 1, 0));
    }

    private void predict(UUID match, UUID player, int home, int away, int liveHome, int liveAway) {
        var result = PredictionScoring.provisionalSettlement(home, away, "1H", liveHome, liveAway, null, null)
                .orElseThrow();
        var current = PlayerTotal.from(player, player.toString(), result, 0);
        projected.merge(player, current, PlayerTotal::add);
        goals.add(match, liveHome, liveAway, current,
                PredictionScoring.settleNextGoal(home, away, "1H", liveHome, liveAway).orElseThrow());
    }
}
