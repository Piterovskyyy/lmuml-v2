package pl.lmuml.football.apifootball;

import java.time.Instant;

import tools.jackson.databind.json.JsonMapper;

final class TestPlayerLeaderboard {

    private TestPlayerLeaderboard() {}

    static String response(String endpoint, long league, int season, Integer appearances) {
        return """
                {
                  "get":"%s",
                  "parameters":{"league":"%d","season":"%d"},
                  "errors":[],
                  "results":1,
                  "paging":{"current":1,"total":1},
                  "response":[{
                    "player":{"id":17,"name":"A. Nowak","photo":"https://media.api-sports.io/football/players/17.png"},
                    "statistics":[
                      {
                        "league":{"id":%d,"season":%d},
                        "team":{"id":201,"name":"FC North"},
                        "games":{"appearences":%s,"minutes":90,"rating":"8.50"},
                        "goals":{"total":3,"assists":2},
                        "cards":{"yellow":1,"red":0}
                      },
                      {
                        "league":{"id":%d,"season":%d},
                        "team":{"id":202,"name":"FC South"},
                        "games":{"appearences":1,"minutes":45},
                        "goals":{"total":3,"assists":2}
                      }
                    ]
                  }]
                }
                """.formatted(endpoint, league, season, league, season, appearances, league, season);
    }

    static ApiFootballPlayerLeaderboardSample sample(JsonMapper json, ApiFootballSnapshot.Endpoint endpoint,
            long league, int season, Instant capturedAt, Integer appearances) {
        return ApiFootballPlayerLeaderboardSample.decode(new ApiFootballSnapshot(endpoint, league, season, capturedAt,
                json.readTree(response(endpoint.path(), league, season, appearances))), json);
    }
}
