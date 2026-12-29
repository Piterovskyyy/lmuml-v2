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
    private static final int MAX_NAMED_TEAMS = 6;
    private static final Comparator<Match> BY_KICKOFF =
            Comparator.comparing(Match::kickoffAt, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(Match::id);
    private static final Comparator<Group> BY_FIRST_MATCH = Comparator.comparing(
            (Group group) -> group.matches().isEmpty() ? null : group.matches().getFirst().kickoffAt(),
            Comparator.nullsLast(Comparator.naturalOrder()));

    private FixtureGroups() {}

    /**
     * The provider lists a rescheduled match as a new one and keeps the old one cancelled. Only one of them is played:
     * the new one, unless players already have the cancelled one in a published round.
     */
    static List<Fixture> withoutReplaced(List<Fixture> fixtures, List<SavedGroup> saved) {
        var assigned = assignments(saved);
        var published = saved.stream().filter(SavedGroup::published).flatMap(group -> group.matchIds().stream())
                .collect(Collectors.toSet());
        return fixtures.stream().filter(fixture -> {
            if (assigned.containsKey(fixture.match().id())) return true;
            return fixtures.stream().noneMatch(other -> other != fixture && sameTie(fixture, other) && (fixture.cancelled()
                    ? !other.cancelled()
                    : other.cancelled() && published.contains(other.match().id())));
        }).toList();
    }

    private static boolean sameTie(Fixture a, Fixture b) {
        if (a.tournamentRound() == null || !a.tournamentRound().equals(b.tournamentRound())) return false;
        if (a.homeTeamId().equals(b.homeTeamId()) && a.awayTeamId().equals(b.awayTeamId())) return true;
        // In a two-legged tie the reversed teams are the other leg.
        return KnockoutStage.fromRound(a.tournamentRound()) == null
                && a.homeTeamId().equals(b.awayTeamId()) && a.awayTeamId().equals(b.homeTeamId());
    }

    static List<Group> plan(List<Fixture> fixtures, List<SavedGroup> saved, boolean championsLeague) {
        var byId = new HashMap<UUID, Fixture>();
        fixtures.forEach(fixture -> byId.put(fixture.match().id(), fixture));

        var groups = new LinkedHashMap<String, Group>();
        for (var group : saved) {
            var matches = group.matchIds().stream().map(byId::get).map(Fixture::match).sorted(BY_KICKOFF).toList();
            groups.put(group.key(), new Group(group.key(), label(group.key(), group.tournamentRound()),
                    group.tournamentRound(), matches, group.roundId(),
                    championsLeague && !group.published() ? leagueWarning(fixtures, group.tournamentRound(), matches) : null));
        }

        var assigned = assignments(saved);
        catalogGroups(fixtures, assigned, championsLeague).forEach(group -> offer(groups, assigned, group));

        boolean hasSemifinals = groups.values().stream()
                .anyMatch(group -> KnockoutStage.SEMI_FINAL.round.equals(group.tournamentRound()));
        var finals = finalFixtures(fixtures);
        if (finals.size() == 1 && finals.getFirst().confirmed()) {
            offer(groups, assigned, group(FINAL_KEY, FINAL_ROUND, finals, null));
        } else if (championsLeague && hasSemifinals) {
            offer(groups, assigned, group(FINAL_KEY, FINAL_ROUND, List.of(), null));
        }
        return groups.values().stream().sorted(BY_FIRST_MATCH).toList();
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
                    groups.add(group(key, round, eligible, championsLeague ? leagueWarning(fixtures, round,
                            eligible.stream().map(Fixture::match).toList()) : null));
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

    /** Every team of the league phase plays exactly once in each of its rounds. */
    private static String leagueWarning(List<Fixture> fixtures, String round, List<Match> block) {
        if (!isLeagueRound(round)) return null;
        var ids = block.stream().map(Match::id).collect(Collectors.toSet());
        var appearances = new TreeMap<String, Integer>(Collator.getInstance(Locale.forLanguageTag("pl")));
        for (var fixture : fixtures) {
            if (!isLeagueRound(fixture.tournamentRound())) continue;
            int count = ids.contains(fixture.match().id()) ? 1 : 0;
            appearances.merge(fixture.match().homeTeam(), count, Integer::sum);
            appearances.merge(fixture.match().awayTeam(), count, Integer::sum);
        }
        var missing = appearances.entrySet().stream().filter(team -> team.getValue() == 0).map(Map.Entry::getKey).toList();
        var repeated = appearances.entrySet().stream().filter(team -> team.getValue() > 1).map(Map.Entry::getKey).toList();
        var warning = Stream.of(named("Bez meczu w tej kolejce", missing), named("Więcej niż jeden mecz", repeated))
                .filter(Objects::nonNull).collect(Collectors.joining(" "));
        return warning.isEmpty() ? null : warning;
    }

    private static String named(String label, List<String> teams) {
        if (teams.isEmpty()) return null;
        int rest = teams.size() - MAX_NAMED_TEAMS;
        return label + ": " + teams.stream().limit(MAX_NAMED_TEAMS).collect(Collectors.joining(", "))
                + (rest > 0 ? " i jeszcze " + rest : "") + ".";
    }

    /** Why the stage has no blocks yet. Empty when it has them. */
    static List<String> gaps(KnockoutStage stage, List<Fixture> fixtures, List<SavedGroup> saved) {
        return split(stage, fixtures.stream().filter(fixture -> stage.round.equals(fixture.tournamentRound())).toList(),
                assignments(saved)).gaps();
    }

    private static Split split(KnockoutStage stage, List<Fixture> fixtures, Map<UUID, String> assigned) {
        var pairs = new LinkedHashMap<Pair, List<Fixture>>();
        for (var fixture : fixtures) {
            var pair = Pair.of(fixture.homeTeamId(), fixture.awayTeamId());
            pairs.computeIfAbsent(pair, ignored -> new ArrayList<>()).add(fixture);
        }

        String firstKey = stage.key + ":first-leg";
        String secondKey = stage.key + ":second-leg";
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
                gaps.add(first.match().homeTeam() + " – " + first.match().awayTeam() + ": " + gap + ".");
                continue;
            }
            boolean reversed = bothFree ? firstKickoff.isAfter(secondKickoff)
                    : secondKey.equals(firstAssignment) || firstKey.equals(secondAssignment);
            firstLegs.add(reversed ? second : first);
            secondLegs.add(reversed ? first : second);
        }
        return gaps.isEmpty()
                ? new Split(List.of(group(firstKey, stage.round, firstLegs, null),
                        group(secondKey, stage.round, secondLegs, null)), gaps)
                : new Split(List.of(), gaps);
    }

    private static Group group(String key, String round, List<Fixture> fixtures, String warning) {
        return new Group(key, label(key, round), round,
                fixtures.stream().map(Fixture::match).sorted(BY_KICKOFF).toList(), null, warning);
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

    record Fixture(Match match, UUID homeTeamId, UUID awayTeamId, String tournamentRound, String providerStatus) {
        private static final Set<String> CONFIRMED = Set.of("NS", "1H", "2H", "ET", "P", "LIVE",
                "HT", "BT", "FT", "AET", "PEN");

        boolean cancelled() {
            return "CANC".equals(providerStatus);
        }

        boolean confirmed() {
            return match.kickoffAt() != null && CONFIRMED.contains(providerStatus);
        }

        boolean startedBy(Instant now) {
            return (match.kickoffAt() != null && !match.kickoffAt().isAfter(now))
                    || switch (providerStatus) {
                        case "1H", "2H", "ET", "P", "LIVE", "HT", "BT", "SUSP", "INT", "FT", "AET", "PEN", "ABD" -> true;
                        default -> false;
                    };
        }
    }

    record SavedGroup(String key, String tournamentRound, UUID roundId, boolean published, List<UUID> matchIds) {}

    private record Split(List<Group> blocks, List<String> gaps) {}

    private record Pair(UUID a, UUID b) {
        static Pair of(UUID a, UUID b) {
            return a.compareTo(b) < 0 ? new Pair(a, b) : new Pair(b, a);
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
