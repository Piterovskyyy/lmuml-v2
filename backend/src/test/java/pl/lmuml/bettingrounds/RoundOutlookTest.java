package pl.lmuml.bettingrounds;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class RoundOutlookTest {

    private static final String PLAY_OFFS = "Knockout Round Play-offs";
    private static final String MATCHDAY_7 = "round:League Stage - 7";
    private static final String MATCHDAY_8 = "round:League Stage - 8";

    @Test
    void proposesTheEarliestFreeBlockThatHasNotStarted() {
        var season = new SeasonSchedule("2027-01-10T12:00:00Z")
                .league(6, "2026-12-09T20:00:00Z")
                .league(8, "2027-01-27T20:00:00Z")
                .league(7, "2027-01-19T20:00:00Z");

        var proposal = season.proposal();
        assertThat(proposal.groupKeys()).containsExactly(MATCHDAY_7);
        assertThat(proposal.draftId()).isNull();
        assertThat(proposal.number()).isEqualTo(1);
        assertThat(proposal.firstKickoffAt()).isEqualTo(Instant.parse("2027-01-19T20:00:00Z"));
        assertThat(proposal.obstacle()).isNull();

        season.published(1, MATCHDAY_7);
        assertThat(season.proposal().groupKeys()).containsExactly(MATCHDAY_8);
        assertThat(season.proposal().number()).isEqualTo(2);
    }

    @Test
    void skipsABlockOnceItsFirstMatchBegins() {
        var season = new SeasonSchedule("2027-01-19T19:59:59Z")
                .league(7, "2027-01-20T20:00:00Z")
                .league(8, "2027-01-27T20:00:00Z");
        season.match("League Stage - 7", 40, 41, "2027-01-19T20:00:00Z", "NS");
        assertThat(season.proposal().groupKeys()).containsExactly(MATCHDAY_7);
        assertThat(season.proposal().firstKickoffAt()).isEqualTo(Instant.parse("2027-01-19T20:00:00Z"));

        season.at("2027-01-19T20:00:00Z");
        assertThat(season.proposal().groupKeys()).containsExactly(MATCHDAY_8);
    }

    @Test
    void proposesABlockWhoseCalledOffMatchHasAnOldDate() {
        for (var status : List.of("CANC", "PST")) {
            var season = new SeasonSchedule("2027-01-22T07:00:00Z").league(8, "2027-01-27T20:00:00Z");
            season.match("League Stage - 8", 40, 41, "2027-01-12T20:00:00Z", status);
            assertThat(season.proposal().groupKeys()).as(status).containsExactly(MATCHDAY_8);
            assertThat(season.proposal().firstKickoffAt()).isEqualTo(Instant.parse("2027-01-27T20:00:00Z"));
            assertThat(season.problems()).isEmpty();
        }
    }

    @Test
    void asksToApproveASavedDraftBeforeProposingAnotherBlock() {
        var season = new SeasonSchedule("2027-01-10T12:00:00Z")
                .league(7, "2027-01-19T20:00:00Z")
                .league(8, "2027-01-27T20:00:00Z")
                .draft(4, MATCHDAY_8);

        var proposal = season.proposal();
        assertThat(proposal.draftId()).isEqualTo(season.rounds.getFirst().id());
        assertThat(proposal.number()).isEqualTo(4);
        assertThat(proposal.groupKeys()).containsExactly(MATCHDAY_8);
    }

    @Test
    void explainsWhyADraftOrABlockCannotBeApprovedYet() {
        var stale = new SeasonSchedule("2027-01-10T12:00:00Z").league(7, "2027-01-19T20:00:00Z").draft(4, MATCHDAY_7);
        stale.match("League Stage - 7", 40, 41, "2027-01-19T20:00:00Z", "NS");
        assertThat(stale.proposal().obstacle()).contains("Usuń szkic");

        var undated = new SeasonSchedule("2027-01-10T12:00:00Z");
        undated.match("League Stage - 7", 0, 1, "2027-01-19T20:00:00Z", "TBD");
        assertThat(undated.proposal().obstacle()).contains("potwierdzonej godziny");
        undated.match("League Stage - 7", 2, 3, "2027-01-19T20:00:00Z", "NS");
        assertThat(undated.proposal().obstacle()).isNull();
    }

    @Test
    void ignoresADraftWithAStartedMatch() {
        var season = new SeasonSchedule("2027-01-19T21:00:00Z")
                .league(7, "2027-01-19T20:00:00Z")
                .league(8, "2027-01-27T20:00:00Z")
                .draft(4, MATCHDAY_7);
        assertThat(season.proposal().groupKeys()).containsExactly(MATCHDAY_8);
    }

    @Test
    void walksThroughTheKnockoutPhaseOneBlockAtATime() {
        var season = new SeasonSchedule("2027-01-28T23:30:00Z")
                .calendar(PLAY_OFFS, "2027-02-16", "2027-02-23")
                .calendar("Final", "2027-06-05")
                .league(8, "2027-01-27T20:00:00Z").published(3, MATCHDAY_8);

        assertThat(season.proposal()).isNull();
        assertThat(season.outlook().noProposalReason())
                .isEqualTo("Baraże: w terminarzu nie ma jeszcze żadnej pary. Runda pojawi się tutaj, "
                        + "gdy będą wszystkie pary i oba mecze każdej z nich. "
                        + "Pierwszy mecz tego etapu według kalendarza: 16.02.2027.");

        season.pairs(PLAY_OFFS, 0, 7, "2027-02-16T20:00:00Z", "2027-02-23T20:00:00Z");
        assertThat(season.proposal()).isNull();
        assertThat(season.outlook().noProposalReason()).startsWith("Baraże: w terminarzu nie ma jeszcze wszystkich meczów");

        season.pairs(PLAY_OFFS, 7, 1, "2027-02-16T20:00:00Z", "2027-02-23T20:00:00Z");
        assertThat(approveNext(season)).containsExactly("knockout-play-off:first-leg");
        assertThat(approveNext(season)).containsExactly("knockout-play-off:second-leg");
        assertThat(season.outlook().noProposalReason()).startsWith("1/8 finału: w terminarzu nie ma jeszcze żadnej pary.");

        season.pairs("Round of 16", 0, 8, "2027-03-09T20:00:00Z", "2027-03-16T20:00:00Z");
        assertThat(approveNext(season)).containsExactly("round-of-16:first-leg");
        assertThat(approveNext(season)).containsExactly("round-of-16:second-leg");
        season.pairs("Quarter-finals", 0, 4, "2027-04-06T19:00:00Z", "2027-04-13T19:00:00Z");
        assertThat(approveNext(season)).containsExactly("quarter-final:first-leg");
        assertThat(approveNext(season)).containsExactly("quarter-final:second-leg");
        season.pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
        assertThat(approveNext(season)).containsExactly("semi-final:first-leg");
        assertThat(approveNext(season)).containsExactly("semi-final:second-leg");

        // The empty reservation for the final is not a round to approve.
        assertThat(season.group("final").matches()).isEmpty();
        assertThat(season.proposal()).isNull();
        assertThat(season.outlook().noProposalReason()).startsWith("Zostaje finał.").endsWith(" 5.06.2027.");

        season.match("Final", 0, 2, "2027-06-05T19:00:00Z", "NS");
        assertThat(approveNext(season)).containsExactly("final");
        assertThat(season.proposal()).isNull();
        assertThat(season.outlook().noProposalReason()).isEqualTo("Wszystkie rundy są zatwierdzone.");
        season.at("2027-06-05T19:00:00Z");
        assertThat(season.outlook().noProposalReason()).startsWith("Finał już się rozpoczął");
    }

    @Test
    void mentionsTheReservedFinalInsteadOfPromisingANewRound() {
        var season = new SeasonSchedule("2027-04-20T12:00:00Z")
                .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z")
                .published(9, "semi-final:first-leg", "semi-final:second-leg", "final");
        assertThat(season.proposal()).isNull();
        assertThat(season.outlook().noProposalReason()).contains("Dodaj finał");
    }

    @Test
    void pointsToADraftThatHoldsTheFinalButCannotBePublished() {
        var season = new SeasonSchedule("2027-04-20T12:00:00Z")
                .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z")
                .published(9, "semi-final:first-leg");
        season.match("Final", 0, 2, "2027-06-05T19:00:00Z", "NS");
        season.draft(10, "semi-final:second-leg", "final").at("2027-05-10T12:00:00Z");
        assertThat(season.proposal()).isNull();
        assertThat(season.outlook().noProposalReason()).isEqualTo("Zostaje finał. Jest w szkicu, którego nie da się już "
                + "opublikować. Usuń ten szkic, a finał pojawi się tutaj.");
    }

    @Test
    void waitsForTheLeaguePhaseBeforeTheSeasonStarts() {
        var season = new SeasonSchedule("2026-08-01T12:00:00Z");
        season.match("Play-offs", 0, 1, "2026-08-20T19:00:00Z", "NS");
        assertThat(season.proposal()).isNull();
        assertThat(season.outlook().noProposalReason()).startsWith("W terminarzu nie ma jeszcze kolejek fazy ligowej.");
    }

    private static List<String> approveNext(SeasonSchedule season) {
        var proposal = season.proposal();
        season.published(proposal.number(), proposal.groupKeys().toArray(String[]::new));
        return proposal.groupKeys();
    }
}
