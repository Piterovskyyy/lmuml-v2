package pl.lmuml.football.matches;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;
import pl.lmuml.football.matches.SeasonMatchesResponse.Team;
import pl.lmuml.football.matches.SeasonTeamPlayer.Position;

@JsonInclude(JsonInclude.Include.ALWAYS)
record SeasonTeamProfile(String seasonCode, Team team, Profile profile,
                         List<RecentTeamMatch> recentMatches, Instant recentMatchesCapturedAt,
                         Players players, List<Coach> coaches, Squad squad) {

    SeasonTeamProfile {
        recentMatches = List.copyOf(recentMatches);
        coaches = List.copyOf(coaches);
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    record Profile(String code, String country, Integer founded, VenueDetails stadium, Instant capturedAt) {}

    record Players(Instant capturedAt, List<SeasonTeamPlayer> items) {
        Players {
            items = List.copyOf(items);
        }
    }

    record Squad(Instant capturedAt, List<SquadPlayer> items) {
        Squad {
            items = List.copyOf(items);
        }
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    record SquadPlayer(long id, String name, String photoUrl, Position position, Integer number, Integer age) {}

    @JsonInclude(JsonInclude.Include.ALWAYS)
    record Coach(long id, String name, String photoUrl, String nationality, LocalDate startedOn,
                 LocalDate endedOn, Trophies trophies) {}

    record Trophies(Instant capturedAt, List<FootballTrophy> items) {
        Trophies {
            items = List.copyOf(items);
        }
    }
}
