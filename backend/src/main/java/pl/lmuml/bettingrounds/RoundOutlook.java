package pl.lmuml.bettingrounds;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import pl.lmuml.bettingrounds.RoundStore.RoundRow;

import static pl.lmuml.bettingrounds.AdminRoundModels.*;
import static pl.lmuml.bettingrounds.FixtureGroups.*;

/** What the organiser should do next. Always computed from the current schedule and never saved. */
final class RoundOutlook {

    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d.MM.yyyy");
    private static final Comparator<Proposal> EARLIEST =
            Comparator.comparing(Proposal::firstKickoffAt, Comparator.nullsLast(Comparator.naturalOrder()));

    private final List<Fixture> fixtures;
    private final List<SavedGroup> saved;
    private final List<Group> groups;
    private final List<RoundRow> rounds;
    private final List<CalendarEntry> calendar;
    private final boolean championsLeague;
    private final Instant now;

    RoundOutlook(List<Fixture> fixtures, List<SavedGroup> saved, List<Group> groups, List<RoundRow> rounds,
                 List<CalendarEntry> calendar, boolean championsLeague, Instant now) {
        this.fixtures = fixtures;
        this.saved = saved;
        this.groups = groups;
        this.rounds = rounds;
        this.calendar = calendar;
        this.championsLeague = championsLeague;
        this.now = now;
    }

    /** A saved draft goes first. Otherwise the earliest free block, because a started block can never be published. */
    Proposal proposal(int nextNumber) {
        var drafts = rounds.stream().filter(round -> round.publishedAt() == null)
                .map(round -> propose(round.id(), round.number(), groupsIn(round.id())))
                .filter(Objects::nonNull).min(EARLIEST);
        return drafts.or(() -> groups.stream().filter(group -> group.assignedRoundId() == null)
                .map(group -> propose(null, nextNumber, List.of(group)))
                .filter(Objects::nonNull).min(EARLIEST)).orElse(null);
    }

    private Proposal propose(UUID draftId, int number, List<Group> blocks) {
        var matches = fixturesOf(blocks);
        if (matches.isEmpty() || matches.stream().anyMatch(fixture -> fixture.startedBy(now))) {
            return null;
        }
        String obstacle = null;
        if (draftId != null && !matchesCatalog(fixtures, saved,
                saved.stream().filter(group -> group.roundId().equals(draftId)).toList(), championsLeague)) {
            obstacle = "Skład bloku zmienił się od zapisu szkicu. Usuń szkic, a pojawi się propozycja z aktualnych meczów.";
        } else if (matches.stream().noneMatch(Fixture::confirmed)) {
            obstacle = "Żaden mecz nie ma jeszcze potwierdzonej godziny. Rundę zatwierdzisz, gdy terminarz poda choć jedną.";
        }
        return new Proposal(draftId, number, blocks.stream().map(Group::key).toList(), firstKickoff(matches), obstacle);
    }

    String noProposalReason() {
        if (!championsLeague) {
            return "W terminarzu nie ma kolejnych meczów, które można dodać do rundy.";
        }
        var finals = fixtures.stream().filter(fixture -> FINAL_ROUND.equals(fixture.tournamentRound())).toList();
        if (finals.stream().anyMatch(fixture -> fixture.startedBy(now))) {
            return "Finał już się rozpoczął, więc nie ma kolejnych rund do zatwierdzenia.";
        }
        var stage = awaitedStage();
        boolean leagueKnown = fixtures.stream().anyMatch(fixture -> isLeagueRound(fixture.tournamentRound()));
        if (stage == KnockoutStage.PLAY_OFF && !leagueKnown) {
            return "W terminarzu nie ma jeszcze kolejek fazy ligowej." + calendarStart("League Stage - 1");
        }
        if (stage != null) {
            boolean anyPair = fixtures.stream().anyMatch(fixture -> stage.round.equals(fixture.tournamentRound()));
            return stage.label + ": w terminarzu nie ma jeszcze "
                    + (anyPair ? "wszystkich meczów tego etapu. " : "żadnej pary. ")
                    + "Runda pojawi się tutaj, gdy będą wszystkie pary i oba mecze każdej z nich." + calendarStart(stage.round);
        }
        if (groups.stream().anyMatch(group -> FINAL_KEY.equals(group.key()) && group.assignedRoundId() != null)) {
            return "Zostaje finał. Ma już miejsce w zapisanej rundzie i dodasz go tam przyciskiem „Dodaj finał”, "
                    + "gdy terminarz poda drużyny i godzinę." + calendarStart(FINAL_ROUND);
        }
        return "Zostaje finał. Runda pojawi się tutaj, gdy terminarz poda drużyny i godzinę." + calendarStart(FINAL_ROUND);
    }

    /** The first knockout stage without both blocks, counted from the last stage that already began. */
    private KnockoutStage awaitedStage() {
        KnockoutStage awaited = null;
        for (var stage : KnockoutStage.values()) {
            boolean complete = groups.stream().filter(group -> stage.round.equals(group.tournamentRound())).count() == 2;
            if (complete) awaited = null;
            else if (awaited == null) awaited = stage;
        }
        return awaited;
    }

    private String calendarStart(String round) {
        LocalDate today = LocalDate.ofInstant(now, WARSAW);
        return calendar.stream().filter(phase -> phase.tournamentRound().equals(round))
                .flatMap(phase -> phase.dates().stream()).min(Comparator.naturalOrder())
                .filter(first -> !first.isBefore(today))
                .map(first -> " Pierwszy mecz tego etapu według kalendarza: " + DAY.format(first) + ".").orElse("");
    }

    private List<Group> groupsIn(UUID roundId) {
        return groups.stream().filter(group -> roundId.equals(group.assignedRoundId())).toList();
    }

    private List<Fixture> fixturesOf(List<Group> blocks) {
        Set<UUID> ids = blocks.stream().flatMap(group -> group.matches().stream()).map(Match::id).collect(Collectors.toSet());
        return fixtures.stream().filter(fixture -> ids.contains(fixture.match().id())).toList();
    }

    private static Instant firstKickoff(List<Fixture> matches) {
        return matches.stream().map(fixture -> fixture.match().kickoffAt()).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).orElse(null);
    }
}
