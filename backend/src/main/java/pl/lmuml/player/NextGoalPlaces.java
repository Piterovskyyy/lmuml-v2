package pl.lmuml.player;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import pl.lmuml.player.PredictionLeaderboard.PlayerTotal;
import pl.lmuml.player.PredictionLeaderboard.Sort;
import pl.lmuml.player.PredictionScoring.NextGoalSettlements;

/** Answers where one more goal in a live match would put a player, given what it changes for everyone. */
final class NextGoalPlaces {

    private final Map<UUID, LiveMatch> matches = new LinkedHashMap<>();

    /** Adds one prediction. {@code current} is what it is worth at the live score. */
    void add(UUID matchId, int homeGoals, int awayGoals, PlayerTotal current, NextGoalSettlements goal) {
        var match = matches.computeIfAbsent(matchId,
                id -> new LiveMatch(homeGoals, awayGoals, new ArrayList<>(), new ArrayList<>()));
        match.homeChanges().add(change(current, goal.home()));
        match.awayChanges().add(change(current, goal.away()));
    }

    /** Empty for a visitor and for a player outside the ranking. */
    List<Outlook> placesOf(UUID playerId, Map<UUID, PlayerTotal> projected, Sort sort) {
        if (playerId == null || !projected.containsKey(playerId)) return List.of();
        return matches.entrySet().stream().map(entry -> {
            var match = entry.getValue();
            return new Outlook(entry.getKey(), match.homeGoals(), match.awayGoals(),
                    placeAfter(match.homeChanges(), playerId, projected, sort),
                    placeAfter(match.awayChanges(), playerId, projected, sort));
        }).toList();
    }

    private static PlayerTotal change(PlayerTotal current, PredictionScoring.Settlement next) {
        return PlayerTotal.from(current.playerId(), current.displayName(), next, 0).subtract(current);
    }

    private static Place placeAfter(Collection<PlayerTotal> changes, UUID playerId, Map<UUID, PlayerTotal> projected,
            Sort sort) {
        var totals = new HashMap<>(projected);
        changes.forEach(change -> totals.merge(change.playerId(), change, PlayerTotal::add));
        return PredictionLeaderboard.rank(totals.values(), sort).stream()
                .filter(placement -> placement.player().playerId().equals(playerId))
                .map(placement -> new Place(placement.position(), placement.player().points()))
                .findFirst().orElseThrow();
    }

    private record LiveMatch(int homeGoals, int awayGoals, List<PlayerTotal> homeChanges,
            List<PlayerTotal> awayChanges) {}

    /** The live score the places start from, and the player's place after a goal for either team. */
    record Outlook(UUID matchId, int homeGoals, int awayGoals, Place home, Place away) {}
    record Place(int position, long points) {}
}
