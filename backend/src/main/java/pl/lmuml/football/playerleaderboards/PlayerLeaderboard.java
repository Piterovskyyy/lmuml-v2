package pl.lmuml.football.playerleaderboards;

import java.time.Instant;
import java.util.List;

public record PlayerLeaderboard(PlayerLeaderboardCategory category, Instant capturedAt, List<Entry> rows) {
    public PlayerLeaderboard {
        rows = List.copyOf(rows);
    }

    public record Entry(int rank, long playerId, String playerName, String playerPhotoUrl,
                        long teamId, String teamName, String teamLogoUrl,
                        Integer appearances, Integer minutes, int value) {}
}
