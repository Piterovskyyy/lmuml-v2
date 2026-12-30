package pl.lmuml.bettingrounds;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import pl.lmuml.bettingrounds.AdminRoundModels.CalendarEntry;
import pl.lmuml.bettingrounds.AdminRoundModels.Group;
import pl.lmuml.bettingrounds.AdminRoundModels.Match;
import pl.lmuml.bettingrounds.AdminRoundModels.Problem;
import pl.lmuml.bettingrounds.AdminRoundModels.Proposal;
import pl.lmuml.bettingrounds.FixtureGroups.Fixture;
import pl.lmuml.bettingrounds.FixtureGroups.SavedGroup;
import pl.lmuml.bettingrounds.RoundStore.RoundRow;

/** A synthetic Champions League season that tests can stop at any moment. */
final class SeasonSchedule {

    private static final int TEAMS = 36;
    private static final UUID SEASON = UUID.randomUUID();

    final List<Fixture> fixtures = new ArrayList<>();
    final List<SavedGroup> saved = new ArrayList<>();
    final List<RoundRow> rounds = new ArrayList<>();
    final List<CalendarEntry> calendar = new ArrayList<>();
    Instant now;

    SeasonSchedule(String now) {
        this.now = Instant.parse(now);
    }

    /** Team i plays at home against i + matchday (in the other half), so every team plays once. */
    SeasonSchedule league(int matchday, String kickoff) {
        int half = TEAMS / 2;
        for (int home = 0; home < half; home++) {
            match("League Stage - " + matchday, home, half + (home + matchday) % half, kickoff, "NS");
        }
        return this;
    }

    SeasonSchedule pairs(String round, int firstPair, int count, String first, String second) {
        for (int pair = firstPair; pair < firstPair + count; pair++) {
            match(round, 2 * pair, 2 * pair + 1, first, "NS");
            match(round, 2 * pair + 1, 2 * pair, second, "NS");
        }
        return this;
    }

    Fixture match(String round, int home, int away, String kickoff, String status) {
        var fixture = new Fixture(new Match(UUID.randomUUID(), kickoff == null ? null : Instant.parse(kickoff),
                "Klub " + home, "Klub " + away), team(home), team(away), round, status, true);
        fixtures.add(fixture);
        return fixture;
    }

    /** The provider adds a new match for the pair and keeps the old one as cancelled. */
    Fixture reschedule(Fixture old, String kickoff) {
        cancel(old);
        var replacement = new Fixture(new Match(UUID.randomUUID(), Instant.parse(kickoff), old.match().homeTeam(),
                old.match().awayTeam()), old.homeTeamId(), old.awayTeamId(), old.tournamentRound(), "NS", true);
        fixtures.add(replacement);
        return replacement;
    }

    void cancel(Fixture old) {
        change(old, "CANC", true);
    }

    /** The last full schedule no longer contains the match, or the import skipped it. */
    void dropFromSchedule(Fixture old) {
        change(old, old.providerStatus(), false);
    }

    Fixture change(Fixture old, String status, boolean listed) {
        var changed = new Fixture(old.match(), old.homeTeamId(), old.awayTeamId(), old.tournamentRound(), status, listed);
        fixtures.set(fixtures.indexOf(old), changed);
        return changed;
    }

    SeasonSchedule published(int number, String... keys) {
        return round(number, now.minus(Duration.ofDays(1)), keys);
    }

    SeasonSchedule draft(int number, String... keys) {
        return round(number, null, keys);
    }

    private SeasonSchedule round(int number, Instant publishedAt, String... keys) {
        var round = new RoundRow(UUID.randomUUID(), SEASON, number, "Runda " + number, publishedAt);
        rounds.add(round);
        for (var key : keys) {
            var group = group(key);
            saved.add(new SavedGroup(key, group.tournamentRound(), round.id(), publishedAt != null,
                    group.matches().stream().map(Match::id).toList()));
        }
        return this;
    }

    SeasonSchedule calendar(String round, String... dates) {
        calendar.add(new CalendarEntry(round, FixtureGroups.phaseLabel(round),
                Arrays.stream(dates).map(LocalDate::parse).toList()));
        return this;
    }

    SeasonSchedule at(String moment) {
        now = Instant.parse(moment);
        return this;
    }

    Group group(String key) {
        return groups().stream().filter(group -> group.key().equals(key)).findFirst().orElseThrow();
    }

    List<Group> groups() {
        return FixtureGroups.plan(current(), saved, true);
    }

    List<Fixture> current() {
        return FixtureGroups.withoutReplaced(fixtures, saved);
    }

    RoundOutlook outlook() {
        return new RoundOutlook(current(), saved, groups(), rounds, calendar, true, now);
    }

    Proposal proposal() {
        int next = rounds.stream().mapToInt(RoundRow::number).max().orElse(0) + 1;
        return outlook().proposal(next);
    }

    List<Problem> problems() {
        return problems(null);
    }

    List<Problem> problems(String lastImportAt) {
        return outlook().problems(proposal(), lastImportAt == null ? null : Instant.parse(lastImportAt));
    }

    private static UUID team(int number) {
        return new UUID(0, number + 1);
    }
}
