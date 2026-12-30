package pl.lmuml.bettingrounds;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import pl.lmuml.bettingrounds.RoundStore.RoundRow;

import static pl.lmuml.bettingrounds.AdminRoundModels.*;
import static pl.lmuml.bettingrounds.FixtureGroups.*;

/** What the organiser should do next. Always computed from the current schedule and never saved. */
final class RoundOutlook {

    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d.MM.yyyy");
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("d.MM.yyyy, HH:mm").withZone(WARSAW);
    /** The daily import plus two hours of slack. */
    private static final Duration IMPORT_EVERY = Duration.ofHours(26);
    private static final Duration SOON = Duration.ofDays(5);
    /** Only an unknown stage name needs a new version of the app, so it is reported earlier. */
    private static final Duration SOON_FOR_NEW_VERSION = Duration.ofDays(14);
    /** Counted from the last match of the block. */
    private static final Duration LOST_BLOCK_VISIBLE = Duration.ofDays(3);
    private static final Pattern QUALIFIER = Pattern.compile("Qualif|Prelim", Pattern.CASE_INSENSITIVE);
    private static final Comparator<Proposal> EARLIEST =
            Comparator.comparing(Proposal::firstKickoffAt, Comparator.nullsLast(Comparator.naturalOrder()));

    private final List<Fixture> schedule;
    private final List<Fixture> fixtures;
    private final List<SavedGroup> saved;
    private final List<Group> groups;
    private final List<RoundRow> rounds;
    private final List<CalendarEntry> calendar;
    private final boolean championsLeague;
    private final Instant now;

    RoundOutlook(List<Fixture> schedule, List<SavedGroup> saved, List<Group> groups, List<RoundRow> rounds,
                 List<CalendarEntry> calendar, boolean championsLeague, Instant now) {
        this.schedule = schedule;
        this.fixtures = withoutReplaced(schedule, saved);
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
        if (matches.isEmpty() || matches.stream().anyMatch(this::started)) {
            return null;
        }
        String obstacle = null;
        if (draftId != null && !matchesCatalog(fixtures, saved,
                saved.stream().filter(group -> group.roundId().equals(draftId)).toList(), championsLeague)) {
            obstacle = "Skład bloku zmienił się od zapisu szkicu. Usuń szkic, a pojawi się propozycja z aktualnych meczów.";
        } else if (matches.stream().noneMatch(Fixture::confirmed)) {
            obstacle = "Żaden mecz nie ma jeszcze potwierdzonej godziny. Rundę zatwierdzisz, gdy terminarz poda choć jedną. "
                    + "Na razie nic nie trzeba robić.";
        }
        return new Proposal(draftId, number, blocks.stream().map(Group::key).toList(), firstKickoff(matches), obstacle);
    }

    String noProposalReason() {
        if (!championsLeague) {
            return "W terminarzu nie ma kolejnych meczów, które można dodać do rundy.";
        }
        if (finalStarted()) {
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
        var savedFinal = savedFinal();
        if (savedFinal != null && !savedFinal.matchIds().isEmpty()) {
            return savedFinal.published() ? "Wszystkie rundy są zatwierdzone."
                    : "Zostaje finał. Jest w szkicu, którego nie da się już opublikować. Usuń ten szkic, a finał pojawi się tutaj.";
        }
        if (savedFinal != null) {
            return "Zostaje finał. Ma już miejsce w zapisanej rundzie i dodasz go tam przyciskiem „Dodaj finał”, "
                    + "gdy terminarz poda drużyny i godzinę." + calendarStart(FINAL_ROUND);
        }
        return "Zostaje finał. Runda pojawi się tutaj, gdy terminarz poda drużyny i godzinę." + calendarStart(FINAL_ROUND);
    }

    /** Everything that can keep a match out of the next rounds and that the organiser would otherwise not notice. */
    List<Problem> problems(Proposal proposal, Instant lastImportAt) {
        var problems = new ArrayList<Problem>();
        if (lastImportAt != null && lastImportAt.plus(IMPORT_EVERY).isBefore(now) && !finalStarted()) {
            problems.add(new Problem("Terminarz pobrano ostatnio " + format(lastImportAt) + ", a powinien odświeżać się "
                    + "codziennie. Naciśnij „Pobierz wyniki”. Jeśli to nie pomoże, sprawdź serwer.", true));
        }
        draftProblems(proposal, problems);
        startedBlocks(problems);
        lateMatches(problems);
        if (championsLeague) {
            incompleteStages(problems);
            unknownStages(problems);
            finalProblems(problems);
        }
        return List.copyOf(problems);
    }

    private void draftProblems(Proposal proposal, List<Problem> problems) {
        for (var round : rounds) {
            var matches = fixturesOf(groupsIn(round.id()));
            if (round.publishedAt() == null && matches.stream().anyMatch(this::started)) {
                problems.add(new Problem("Szkic rundy " + round.number() + ": mecz już się rozpoczął, więc szkicu nie da się "
                        + "opublikować. Usuń go, a bloki, które się nie zaczęły, wrócą do wyboru.", soon(matches)));
            }
        }
        if (proposal == null || proposal.draftId() == null) return;
        for (var group : freeBlocks()) {
            var matches = fixturesOf(List.of(group));
            var first = firstKickoff(matches);
            boolean nearer = first != null && (proposal.firstKickoffAt() == null || first.isBefore(proposal.firstKickoffAt()));
            if (nearer && matches.stream().noneMatch(this::started)) {
                problems.add(new Problem(group.label() + ": pierwszy mecz " + format(first) + ", a blok nie jest w żadnej "
                        + "rundzie. Zapisz go w panelu w nowej rundzie, bo szkic rundy " + proposal.number()
                        + " jest późniejszy.", soon(matches)));
            }
        }
    }

    private void startedBlocks(List<Problem> problems) {
        for (var group : freeBlocks()) {
            var matches = fixturesOf(List.of(group));
            if (matches.stream().anyMatch(this::started)
                    && matches.stream().anyMatch(fixture -> !fixture.calledOff()
                            && fixture.startsAfter(now.minus(LOST_BLOCK_VISIBLE)))) {
                problems.add(new Problem(group.label() + ": co najmniej jeden mecz już się rozpoczął, a blok nie jest w żadnej "
                        + "opublikowanej rundzie. Nie da się go już dodać do typowania.", false));
            }
        }
    }

    private void lateMatches(List<Problem> problems) {
        for (var fixture : late(schedule, saved, championsLeague)) {
            if (started(fixture)) continue;
            problems.add(new Problem(phaseLabel(fixture.tournamentRound()) + ": meczu " + fixture.teamsAndDate()
                    + " nie ma w typowaniu. Pojawił się w terminarzu po zatwierdzeniu rundy, więc nie da się go już dodać.",
                    false));
        }
    }

    private void incompleteStages(List<Problem> problems) {
        var assignedKeys = saved.stream().map(SavedGroup::key).collect(Collectors.toSet());
        var assignedIds = saved.stream().flatMap(group -> group.matchIds().stream()).collect(Collectors.toSet());
        for (var stage : KnockoutStage.values()) {
            var waiting = fixtures.stream().filter(fixture -> stage.round.equals(fixture.tournamentRound()))
                    .filter(fixture -> upcoming(fixture) && !assignedIds.contains(fixture.match().id())).toList();
            if (waiting.isEmpty() || assignedKeys.containsAll(stage.keys())) {
                continue;
            }
            var gaps = gaps(stage, fixtures, saved);
            if (!gaps.isEmpty()) {
                problems.add(new Problem(stage.label + ": tych meczów nie można jeszcze dodać do rundy. "
                        + String.join(" ", gaps) + " Na razie nic nie trzeba robić: blok pojawi się, gdy dostawca poprawi "
                        + "terminarz. Jeśli nie zdąży przed pierwszym meczem, bloku nie będzie w typowaniu.", soon(waiting)));
            }
        }
    }

    private void unknownStages(List<Problem> problems) {
        var firstLeagueKickoff = firstKickoff(fixtures.stream()
                .filter(fixture -> isLeagueRound(fixture.tournamentRound())).toList());
        var unknown = new TreeMap<String, List<Fixture>>();
        for (var fixture : fixtures) {
            var round = Objects.requireNonNullElse(fixture.tournamentRound(), "");
            if (fixture.listed() && upcoming(fixture) && !includesCalendarRound(round, true)
                    && !qualifier(fixture, round, firstLeagueKickoff)) {
                unknown.computeIfAbsent(round, ignored -> new ArrayList<>()).add(fixture);
            }
        }
        unknown.forEach((round, matches) -> problems.add(new Problem(
                (round.isBlank() ? "Mecze bez nazwy etapu" : "Nieznana nazwa etapu „" + round + "”")
                        + ", liczba meczów: " + matches.size() + ". Aplikacja nie doda ich do żadnej rundy. "
                        + "Jeśli to mecze Ligi Mistrzów, potrzebna jest poprawka w aplikacji.",
                within(SOON_FOR_NEW_VERSION, firstKickoff(matches), now))));
    }

    /** The provider uses the bare name "Play-offs" for the last qualifying round, before the league phase. */
    private static boolean qualifier(Fixture fixture, String round, Instant firstLeagueKickoff) {
        if (QUALIFIER.matcher(round).find()) return true;
        var kickoff = fixture.match().kickoffAt();
        return "Play-offs".equals(round)
                && (firstLeagueKickoff == null || kickoff != null && kickoff.isBefore(firstLeagueKickoff));
    }

    private void finalProblems(List<Problem> problems) {
        var finals = finals();
        var savedFinal = savedFinal();
        if (finals.isEmpty() || savedFinal != null && !savedFinal.matchIds().isEmpty()) return;
        if (finals.size() > 1) {
            problems.add(new Problem("W terminarzu jest kilka finałów: " + finals.stream().map(Fixture::teams)
                    .collect(Collectors.joining(", ")) + ". Finał dodasz do rundy, gdy zostanie jeden. "
                    + "Na razie nic nie trzeba robić.", soon(finals)));
            return;
        }
        var fixture = finals.getFirst();
        if (fixture.calledOff()) {
            calledOffFinal(fixture, problems);
            return;
        }
        if (savedFinal == null) return;
        int number = rounds.stream().filter(round -> round.id().equals(savedFinal.roundId())).findFirst().orElseThrow().number();
        if (started(fixture)) {
            problems.add(new Problem("Finał " + fixture.teams() + " rozpoczął się, zanim trafił do rundy " + number
                    + ". Nie da się go już dodać.", false));
        } else if (fixture.confirmed()) {
            problems.add(new Problem("Finału " + fixture.teams() + " nie ma jeszcze w rundzie " + number
                    + ". Dodaj go w „Zapisanych rundach” przed " + format(fixture.match().kickoffAt())
                    + ", potem się nie da." + (fixture.listed() ? "" : " Ostatni terminarz go nie zawiera, więc najpierw "
                    + "sprawdź, czy ten mecz jest aktualny."), soon(finals)));
        }
    }

    private void calledOffFinal(Fixture fixture, List<Problem> problems) {
        var skipped = skippedFor(List.of(fixture), schedule, fixtures);
        // Its old date counts too: that is when the organiser expects the final.
        boolean urgent = Stream.concat(Stream.of(fixture), skipped.stream()).filter(this::upcoming)
                .anyMatch(entry -> soon(entry.match().kickoffAt(), now));
        problems.add(new Problem("Finał " + fixture.teams() + " jest odwołany lub przełożony, więc nie da się go teraz dodać "
                + "do rundy. " + (skipped.isEmpty()
                        ? "Będzie to możliwe, jeśli terminarz poda nowy termin. Na razie nic nie trzeba robić."
                        : String.join(" ", skippedNames(skipped)) + " Naciśnij „Pobierz wyniki”, a jeśli to nie pomoże, "
                        + "poczekaj na następne pobranie terminarza."), urgent));
    }

    private List<Fixture> finals() {
        return fixtures.stream().filter(fixture -> FINAL_ROUND.equals(fixture.tournamentRound())).toList();
    }

    private SavedGroup savedFinal() {
        return saved.stream().filter(group -> FINAL_KEY.equals(group.key())).findFirst().orElse(null);
    }

    private boolean finalStarted() {
        return finals().stream().anyMatch(this::started);
    }

    private boolean started(Fixture fixture) {
        return fixture.startedBy(now);
    }

    private boolean upcoming(Fixture fixture) {
        return !started(fixture) && fixture.startsAfter(now);
    }

    private List<Group> freeBlocks() {
        return groups.stream().filter(group -> group.assignedRoundId() == null && !group.matches().isEmpty()).toList();
    }

    /** Whether the first of these matches that can still be played begins within the reminder window. */
    private boolean soon(List<Fixture> matches) {
        return soon(firstKickoff(matches.stream().filter(this::upcoming).toList()), now);
    }

    static boolean soon(Instant kickoff, Instant now) {
        return within(SOON, kickoff, now);
    }

    private static boolean within(Duration period, Instant kickoff, Instant now) {
        return kickoff != null && !kickoff.isAfter(now.plus(period));
    }

    static String format(Instant kickoff) {
        return TIME.format(kickoff);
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
}
