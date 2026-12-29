package pl.lmuml.bettingrounds;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import pl.lmuml.bettingrounds.AdminRoundModels.Match;

import static org.assertj.core.api.Assertions.assertThat;

class FixtureGroupsTest {

    private static final String FIRST_LEGS = "semi-final:first-leg";
    private static final String SECOND_LEGS = "semi-final:second-leg";

    @Test
    void replacesACancelledMatchThatIsInNoRound() {
        var season = semifinals();
        var replacement = season.reschedule(season.fixtures.getFirst(), "2027-04-28T19:00:00Z");
        assertThat(ids(season, FIRST_LEGS)).hasSize(2).contains(replacement.match().id());
        assertThat(ids(season, SECOND_LEGS)).hasSize(2);

        var league = new SeasonSchedule("2027-01-10T12:00:00Z").league(7, "2027-01-19T20:00:00Z");
        var moved = league.reschedule(league.fixtures.getFirst(), "2027-01-20T20:00:00Z");
        assertThat(ids(league, "round:League Stage - 7")).hasSize(18).contains(moved.match().id());
    }

    @Test
    void keepsACancelledMatchWithoutAReplacement() {
        var season = semifinals();
        var cancelled = season.fixtures.getFirst();
        season.cancel(cancelled);
        assertThat(ids(season, FIRST_LEGS)).hasSize(2).contains(cancelled.match().id());
    }

    @Test
    void keepsTheCancelledMatchOfAPublishedRoundAndStillOffersTheSecondLegs() {
        var season = semifinals().published(8, FIRST_LEGS);
        var cancelled = season.fixtures.getFirst();
        season.reschedule(cancelled, "2027-04-28T19:00:00Z");
        assertThat(ids(season, FIRST_LEGS)).hasSize(2).contains(cancelled.match().id());
        assertThat(season.proposal().groupKeys()).containsExactly(SECOND_LEGS);
    }

    @Test
    void asksToRebuildADraftWithACancelledMatchThatHasAReplacement() {
        var season = semifinals().draft(8, FIRST_LEGS);
        season.reschedule(season.fixtures.getFirst(), "2027-04-28T19:00:00Z");
        assertThat(season.proposal().draftId()).isNotNull();
        assertThat(season.proposal().obstacle()).contains("Usuń szkic");
    }

    @Test
    void usesTheNewFinalInsteadOfTheCancelledOne() {
        var season = semifinals();
        var cancelled = season.match("Final", 0, 2, "2027-06-05T19:00:00Z", "CANC");
        var replacement = season.match("Final", 2, 0, "2027-06-06T19:00:00Z", "NS");
        assertThat(ids(season, "final")).containsExactly(replacement.match().id()).doesNotContain(cancelled.match().id());
        assertThat(FixtureGroups.confirmedFinal(season.current())).isEqualTo(replacement.match());

        season.match("Final", 0, 3, "2027-06-06T19:00:00Z", "NS");
        assertThat(FixtureGroups.confirmedFinal(season.current())).as("two different finals stay ambiguous").isNull();
    }

    private static SeasonSchedule semifinals() {
        return new SeasonSchedule("2027-04-20T12:00:00Z")
                .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
    }

    private static List<UUID> ids(SeasonSchedule season, String key) {
        return season.group(key).matches().stream().map(Match::id).toList();
    }
}
