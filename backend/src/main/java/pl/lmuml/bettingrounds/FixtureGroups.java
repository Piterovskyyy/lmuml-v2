package pl.lmuml.bettingrounds;

import java.text.Collator;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static pl.lmuml.bettingrounds.AdminRoundModels.Group;
import static pl.lmuml.bettingrounds.AdminRoundModels.Match;

final class FixtureGroups {

    static final String FINAL_KEY = "final";
    static final String FINAL_ROUND = "Final";
    private static final Pattern LEAGUE_ROUND = Pattern.compile("League Stage - (\\d+)");
    private static final int MAX_NAMED = 6;
    // The button does nothing without the manual import process or after its daily limit.
    private static final String BEFORE_APPROVAL = "Po zatwierdzeniu nie da się dodać ani usunąć meczu. Najpierw naciśnij "
            + "„Pobierz wyniki”, a jeśli to nie zadziała i jest czas, poczekaj na jutrzejsze pobranie terminarza. "
            + "Gdy ostrzeżenie zostanie, i tak zatwierdź rundę przed pierwszym meczem.";
    private static final Comparator<Match> BY_KICKOFF =
            Comparator.comparing(Match::kickoffAt, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(Match::id);
    private static final Comparator<Group> BY_FIRST_MATCH = Comparator.comparing(
            (Group group) -> group.matches().isEmpty() ? null : group.matches().getFirst().kickoffAt(),
            Comparator.nullsLast(Comparator.naturalOrder()));

    private FixtureGroups() {}

    /**
     * The provider leaves behind matches that nobody will play: called off ones that it lists again under a new number, and
     * ones that the last full schedule no longer contains. They must not hold up a whole stage. One of them goes only when
     * another match took its place. Otherwise the import may have skipped a real match, so it stays and gets a warning.
     */
    static List<Fixture> withoutReplaced(List<Fixture> schedule, List<SavedGroup> saved) {
        var assigned = assignments(saved);
        var published = saved.stream().filter(SavedGroup::published).flatMap(group -> group.matchIds().stream())
                .collect(Collectors.toSet());
        return schedule.stream().filter(fixture -> assigned.containsKey(fixture.match().id())
                || !displaced(fixture, schedule) && schedule.stream().noneMatch(other -> sameTie(fixture, other)
                        && (other.standing() > fixture.standing()
                                // Players already have this match, and a published round never changes.
                                || !other.expected() && published.contains(other.match().id())))).toList();
    }

    private static boolean sameTie(Fixture a, Fixture b) {
        if (a.tournamentRound() == null || !a.tournamentRound().equals(b.tournamentRound())) return false;
        if (FINAL_ROUND.equals(a.tournamentRound())) return true;
        if (a.homeTeamId().equals(b.homeTeamId()) && a.awayTeamId().equals(b.awayTeamId())) return true;
        // In a two-legged tie the reversed teams are the other leg.
        return KnockoutStage.fromRound(a.tournamentRound()) == null && a.pair().equals(b.pair());
    }

    /** Its teams play someone else in this round, or the stage already has all its pairs. */
    private static boolean displaced(Fixture fixture, List<Fixture> schedule) {
        var round = fixture.tournamentRound();
        var stage = round == null ? null : KnockoutStage.fromRound(round);
        if (fixture.expected() || stage == null && (fixture.listed() || !isLeagueRound(round))) return false;
        var pairs = schedule.stream().filter(other -> other.expected() && round.equals(other.tournamentRound()))
                .map(Fixture::pair).collect(Collectors.toSet());
        return !pairs.contains(fixture.pair())
                && (stage != null && pairs.size() >= stage.pairs || pairs.stream().anyMatch(fixture.pair()::sharesTeam));
    }

    /** Matches that players will not get, because their block was published without them. */
    static List<Fixture> late(List<Fixture> schedule, List<SavedGroup> saved, boolean championsLeague) {
        var fixtures = withoutReplaced(schedule, saved);
        var assigned = assignments(saved);
        var published = saved.stream().filter(group -> group.published() && !group.matchIds().isEmpty())
                .map(SavedGroup::key).collect(Collectors.toSet());
        var blocks = new HashMap<UUID, String>();
        catalogGroups(fixtures, assigned, championsLeague)
                .forEach(group -> group.matches().forEach(match -> blocks.put(match.id(), group.key())));
        finalFixtures(fixtures).forEach(fixture -> blocks.put(fixture.match().id(), FINAL_KEY));
        return schedule.stream().filter(Fixture::expected).filter(fixture -> !assigned.containsKey(fixture.match().id()))
                .filter(fixture -> {
                    if (!fixtures.contains(fixture) || published.contains(blocks.get(fixture.match().id()))) return true;
                    var stage = championsLeague && fixture.tournamentRound() != null
                            ? KnockoutStage.fromRound(fixture.tournamentRound()) : null;
                    return stage != null && published.containsAll(stage.keys());
                }).toList();
    }

    /** Takes the whole schedule, because the warnings also name entries that no block contains. */
    static List<Group> plan(List<Fixture> schedule, List<SavedGroup> saved, boolean championsLeague) {
        var fixtures = withoutReplaced(schedule, saved);
        var byId = new HashMap<UUID, Fixture>();
        fixtures.forEach(fixture -> byId.put(fixture.match().id(), fixture));

        var groups = new LinkedHashMap<String, Group>();
        for (var group : saved) {
            var matches = group.matchIds().stream().map(byId::get).map(Fixture::match).sorted(BY_KICKOFF).toList();
            groups.put(group.key(), new Group(group.key(), label(group.key(), group.tournamentRound()),
                    group.tournamentRound(), matches, group.roundId(), null));
        }

        var assigned = assignments(saved);
        catalogGroups(fixtures, assigned, championsLeague).forEach(group -> offer(groups, assigned, group));

        boolean hasSemifinals = groups.values().stream()
                .anyMatch(group -> KnockoutStage.SEMI_FINAL.round.equals(group.tournamentRound()));
        var finals = finalFixtures(fixtures);
        if (finals.size() == 1 && finals.getFirst().confirmed()) {
            offer(groups, assigned, group(FINAL_KEY, FINAL_ROUND, finals));
        } else if (championsLeague && hasSemifinals) {
            offer(groups, assigned, group(FINAL_KEY, FINAL_ROUND, List.of()));
        }
        var published = saved.stream().filter(SavedGroup::published).map(SavedGroup::key).collect(Collectors.toSet());
        return groups.values().stream().map(group -> published.contains(group.key()) ? group
                : new Group(group.key(), group.label(), group.tournamentRound(), group.matches(), group.assignedRoundId(),
                        warning(schedule, fixtures, group, championsLeague))).sorted(BY_FIRST_MATCH).toList();
    }

    static boolean matchesCatalog(List<Fixture> fixtures, List<SavedGroup> saved, List<SavedGroup> selected,
                                  boolean championsLeague) {
        var catalogMatchIds = new HashMap<String, Set<UUID>>();
        var assigned = assignments(saved);
        catalogGroups(fixtures, assigned, championsLeague)
                .forEach(group -> catalogMatchIds.put(group.key(), matchIds(group)));
        catalogMatchIds.put(FINAL_KEY, finalFixtures(fixtures).stream()
                .map(fixture -> fixture.match().id()).collect(Collectors.toSet()));

        // The vacant final is deliberately filled only by the explicit attach flow.
        return selected.stream().allMatch(group -> (FINAL_KEY.equals(group.key()) && group.matchIds().isEmpty())
                || Set.copyOf(group.matchIds()).equals(catalogMatchIds.get(group.key())));
    }

    private static Set<UUID> matchIds(Group group) {
        return group.matches().stream().map(Match::id).collect(Collectors.toSet());
    }

    private static Map<UUID, String> assignments(List<SavedGroup> saved) {
        var assigned = new HashMap<UUID, String>();
        saved.forEach(group -> group.matchIds().forEach(id -> assigned.put(id, group.key())));
        return assigned;
    }

    private static List<Group> catalogGroups(List<Fixture> fixtures, Map<UUID, String> assigned, boolean championsLeague) {
        var byRound = new LinkedHashMap<String, List<Fixture>>();
        for (var fixture : fixtures) {
            String round = fixture.tournamentRound();
            if (round != null && !round.isBlank() && !FINAL_ROUND.equals(round)) {
                byRound.computeIfAbsent(round, ignored -> new ArrayList<>()).add(fixture);
            }
        }

        var groups = new ArrayList<Group>();
        byRound.forEach((round, matches) -> {
            var stage = KnockoutStage.fromRound(round);
            if (championsLeague && stage != null) {
                groups.addAll(split(stage, matches, assigned).blocks());
            } else if (!championsLeague || isLeagueRound(round)) {
                var key = "round:" + round;
                // Keep published assignments stable when the provider relabels a single fixture.
                var eligible = matches.stream()
                        .filter(fixture -> key.equals(assigned.getOrDefault(fixture.match().id(), key))).toList();
                if (!eligible.isEmpty()) {
                    groups.add(group(key, round, eligible));
                }
            }
        });
        return groups;
    }

    private static List<Fixture> finalFixtures(List<Fixture> fixtures) {
        return fixtures.stream().filter(fixture -> FINAL_ROUND.equals(fixture.tournamentRound())).toList();
    }

    static boolean finalOmitted(List<Fixture> fixtures, Instant now) {
        var finals = finalFixtures(fixtures);
        if (finals.size() != 1) return false;
        var fixture = finals.getFirst();
        return Set.of("CANC", "WO", "AWD").contains(fixture.providerStatus())
                || (fixture.confirmed() && fixture.startedBy(now));
    }

    static Match confirmedFinal(List<Fixture> fixtures) {
        var finals = finalFixtures(fixtures);
        return finals.size() == 1 && finals.getFirst().confirmed() ? finals.getFirst().match() : null;
    }

    /** The deadline for publishing these matches. Null when none of them has a date. */
    static Instant firstKickoff(List<Fixture> matches) {
        return matches.stream().filter(fixture -> !fixture.calledOff()).map(fixture -> fixture.match().kickoffAt())
                .filter(Objects::nonNull).min(Comparator.naturalOrder()).orElse(null);
    }

    static boolean includesCalendarRound(String round, boolean championsLeague) {
        return !championsLeague || isLeagueRound(round)
                || KnockoutStage.fromRound(round) != null || FINAL_ROUND.equals(round);
    }

    static boolean isLeagueRound(String round) {
        return round != null && LEAGUE_ROUND.matcher(round).matches();
    }

    static String phaseLabel(String round) {
        return label("", round);
    }

    private static void offer(Map<String, Group> groups, Map<UUID, String> assigned, Group group) {
        if (group.matches().stream().noneMatch(match -> assigned.containsKey(match.id()))) {
            groups.putIfAbsent(group.key(), group);
        }
    }

    /** What the organiser should know before approving the block. It never stops them. */
    private static String warning(List<Fixture> schedule, List<Fixture> fixtures, Group group, boolean championsLeague) {
        var ids = matchIds(group);
        var matches = fixtures.stream().filter(fixture -> ids.contains(fixture.match().id())).toList();
        var unlisted = matches.stream().filter(fixture -> !fixture.listed()).map(Fixture::teams).toList();
        var calledOff = matches.stream().filter(Fixture::calledOff).toList();
        var warnings = new ArrayList<String>();
        if (championsLeague && isLeagueRound(group.tournamentRound())) warnings.addAll(leagueWarnings(fixtures, ids));
        warnings.addAll(named("Ostatni terminarz nie zawiera", unlisted));
        warnings.addAll(named("Odwołane lub przełożone", calledOff.stream().map(Fixture::teams).toList()));
        warnings.addAll(skippedNames(skippedFor(calledOff, schedule, fixtures)));
        return warnings.isEmpty() ? null : String.join(" ", warnings) + " " + BEFORE_APPROVAL;
    }

    /**
     * Entries left out because the last schedule has the same match only as called off. One of them may be its real new
     * date that the import skipped, and approving the block would then take the match away from the players.
     */
    static List<Fixture> skippedFor(List<Fixture> calledOff, List<Fixture> schedule, List<Fixture> fixtures) {
        return schedule.stream().filter(fixture -> fixture.playable() && !fixtures.contains(fixture)
                && calledOff.stream().anyMatch(other -> sameTie(fixture, other))).toList();
    }

    static List<String> skippedNames(List<Fixture> skipped) {
        return named("Pominięte terminy, których nie ma w ostatnim terminarzu",
                skipped.stream().map(Fixture::teamsAndDate).toList());
    }

    /** Every team of the league phase plays exactly once in each of its rounds. */
    private static List<String> leagueWarnings(List<Fixture> fixtures, Set<UUID> ids) {
        var appearances = new TreeMap<String, Integer>(Collator.getInstance(Locale.forLanguageTag("pl")));
        for (var fixture : fixtures) {
            if (!isLeagueRound(fixture.tournamentRound())) continue;
            int count = ids.contains(fixture.match().id()) ? 1 : 0;
            appearances.merge(fixture.match().homeTeam(), count, Integer::sum);
            appearances.merge(fixture.match().awayTeam(), count, Integer::sum);
        }
        var missing = appearances.entrySet().stream().filter(team -> team.getValue() == 0).map(Map.Entry::getKey).toList();
        var repeated = appearances.entrySet().stream().filter(team -> team.getValue() > 1).map(Map.Entry::getKey).toList();
        return Stream.of(named("Bez meczu w tej kolejce", missing), named("Więcej niż jeden mecz", repeated))
                .flatMap(List::stream).toList();
    }

    private static List<String> named(String label, List<String> names) {
        if (names.isEmpty()) return List.of();
        int rest = names.size() - MAX_NAMED;
        return List.of(label + ": " + names.stream().limit(MAX_NAMED).collect(Collectors.joining(", "))
                + (rest > 0 ? " i jeszcze " + rest : "") + ".");
    }

    /** Why the stage has no blocks yet. Empty when it has them. */
    static List<String> gaps(KnockoutStage stage, List<Fixture> fixtures, List<SavedGroup> saved) {
        return split(stage, fixtures.stream().filter(fixture -> stage.round.equals(fixture.tournamentRound())).toList(),
                assignments(saved)).gaps();
    }

    private static Split split(KnockoutStage stage, List<Fixture> fixtures, Map<UUID, String> assigned) {
        var pairs = new LinkedHashMap<Pair, List<Fixture>>();
        for (var fixture : fixtures) {
            // A published block may still have a match from before the provider corrected the draw.
            if (!displaced(fixture, fixtures)) pairs.computeIfAbsent(fixture.pair(), ignored -> new ArrayList<>()).add(fixture);
        }

        String firstKey = stage.keys().getFirst();
        String secondKey = stage.keys().getLast();
        var firstLegs = new ArrayList<Fixture>();
        var secondLegs = new ArrayList<Fixture>();
        var gaps = new ArrayList<String>();
        if (pairs.size() != stage.pairs) {
            gaps.add("Par w terminarzu: " + pairs.size() + " zamiast " + stage.pairs + ".");
        }
        for (var pair : pairs.values()) {
            var first = pair.getFirst();
            var second = pair.getLast();
            String firstAssignment = assigned.get(first.match().id());
            String secondAssignment = assigned.get(second.match().id());
            boolean bothFree = firstAssignment == null && secondAssignment == null;
            Instant firstKickoff = first.match().kickoffAt();
            Instant secondKickoff = second.match().kickoffAt();
            String gap = null;
            if (pair.size() == 1) {
                gap = "brakuje drugiego meczu";
            } else if (pair.size() > 2) {
                gap = "meczów w terminarzu jest " + pair.size() + " zamiast 2";
            } else if (!first.homeTeamId().equals(second.awayTeamId())) {
                gap = "w obu meczach gospodarzem jest " + first.match().homeTeam();
            } else if (firstAssignment != null && !firstAssignment.equals(firstKey) && !firstAssignment.equals(secondKey)
                    || secondAssignment != null && !secondAssignment.equals(firstKey) && !secondAssignment.equals(secondKey)
                    || firstAssignment != null && firstAssignment.equals(secondAssignment)) {
                gap = "mecz jest już w innym bloku";
            } else if (bothFree && (firstKickoff == null || secondKickoff == null)) {
                gap = "brakuje terminu meczu";
            } else if (bothFree && firstKickoff.equals(secondKickoff)) {
                gap = "oba mecze mają ten sam termin";
            }
            if (gap != null) {
                gaps.add(first.teams() + ": " + gap + ".");
                continue;
            }
            boolean reversed = bothFree ? firstKickoff.isAfter(secondKickoff)
                    : secondKey.equals(firstAssignment) || firstKey.equals(secondAssignment);
            firstLegs.add(reversed ? second : first);
            secondLegs.add(reversed ? first : second);
        }
        return gaps.isEmpty()
                ? new Split(List.of(group(firstKey, stage.round, firstLegs),
                        group(secondKey, stage.round, secondLegs)), gaps)
                : new Split(List.of(), gaps);
    }

    private static Group group(String key, String round, List<Fixture> fixtures) {
        return new Group(key, label(key, round), round,
                fixtures.stream().map(Fixture::match).sorted(BY_KICKOFF).toList(), null, null);
    }

    private static String label(String key, String round) {
        var leagueRound = LEAGUE_ROUND.matcher(round);
        if (leagueRound.matches()) {
            return "Faza ligowa · kolejka " + leagueRound.group(1);
        }
        if (FINAL_ROUND.equals(round)) {
            return "Finał";
        }
        var stage = KnockoutStage.fromRound(round);
        if (stage == null) {
            return round;
        }
        if (key.endsWith(":first-leg")) {
            return stage.label + " · pierwsze mecze";
        }
        if (key.endsWith(":second-leg")) {
            return stage.label + " · rewanże";
        }
        return stage.label;
    }

    /** Listed means that the last full schedule contained the match or that this is not known. */
    record Fixture(Match match, UUID homeTeamId, UUID awayTeamId, String tournamentRound, String providerStatus,
                   boolean listed) {
        private static final Set<String> CONFIRMED = Set.of("NS", "1H", "2H", "ET", "P", "LIVE",
                "HT", "BT", "FT", "AET", "PEN");
        private static final Set<String> CALLED_OFF = Set.of("CANC", "PST");

        String teams() {
            return match.homeTeam() + " – " + match.awayTeam();
        }

        String teamsAndDate() {
            return teams() + " (" + (match.kickoffAt() == null ? "bez terminu" : RoundOutlook.format(match.kickoffAt())) + ")";
        }

        Pair pair() {
            return Pair.of(homeTeamId, awayTeamId);
        }

        /** The provider still lists the match and nobody has called it off. */
        boolean expected() {
            return standing() == 3;
        }

        /** Which of two entries of one match counts: a listed one before any other, then one that was not called off. */
        int standing() {
            return (listed ? 2 : 0) + (playable() ? 1 : 0);
        }

        private boolean playable() {
            return !calledOff() && !"ABD".equals(providerStatus);
        }

        boolean confirmed() {
            return match.kickoffAt() != null && CONFIRMED.contains(providerStatus);
        }

        boolean calledOff() {
            return CALLED_OFF.contains(providerStatus);
        }

        /** A match that was called off has not begun, even when its old date is over. */
        boolean startedBy(Instant now) {
            return switch (providerStatus) {
                case "1H", "2H", "ET", "P", "LIVE", "HT", "BT", "SUSP", "INT", "FT", "AET", "PEN", "ABD" -> true;
                default -> !calledOff() && !startsAfter(now);
            };
        }

        /** Also true without a date. */
        boolean startsAfter(Instant now) {
            return match.kickoffAt() == null || match.kickoffAt().isAfter(now);
        }
    }

    record SavedGroup(String key, String tournamentRound, UUID roundId, boolean published, List<UUID> matchIds) {}

    private record Split(List<Group> blocks, List<String> gaps) {}

    record Pair(UUID a, UUID b) {
        static Pair of(UUID a, UUID b) {
            return a.compareTo(b) < 0 ? new Pair(a, b) : new Pair(b, a);
        }

        boolean sharesTeam(Pair other) {
            return a.equals(other.a) || a.equals(other.b) || b.equals(other.a) || b.equals(other.b);
        }
    }

    enum KnockoutStage {
        PLAY_OFF("knockout-play-off", "Knockout Round Play-offs", "Baraże", 8),
        ROUND_OF_16("round-of-16", "Round of 16", "1/8 finału", 8),
        QUARTER_FINAL("quarter-final", "Quarter-finals", "Ćwierćfinały", 4),
        SEMI_FINAL("semi-final", "Semi-finals", "Półfinały", 2);

        final String key;
        final String round;
        final String label;
        final int pairs;

        KnockoutStage(String key, String round, String label, int pairs) {
            this.key = key;
            this.round = round;
            this.label = label;
            this.pairs = pairs;
        }

        List<String> keys() {
            return List.of(key + ":first-leg", key + ":second-leg");
        }

        static KnockoutStage fromRound(String round) {
            return switch (round) {
                case "Knockout Round Play-offs" -> PLAY_OFF;
                case "Round of 16" -> ROUND_OF_16;
                case "Quarter-finals" -> QUARTER_FINAL;
                case "Semi-finals" -> SEMI_FINAL;
                default -> null;
            };
        }
    }
}
