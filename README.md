# LMuML

A full-stack football prediction app for playing through a season with friends. Submit picks by round, follow matches live, and compare your results with other players.

[Run a writable demo](#run-the-demo) · [Explore the architecture](#architecture) · [Review the quality checks](#quality-checks)

The local demo runs with Docker Compose and fictional data. It requires no API-Football key.

## See it in action

<table>
  <thead>
    <tr><th>Round predictions</th><th>Match centre</th><th>Player rankings</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="#matchday-and-predictions"><img src="docs/demo/gallery/desktop/player-predictions.webp" width="245" alt="Saved predictions in the desktop round editor"></a></td>
      <td><a href="#match-centre"><img src="docs/demo/gallery/desktop/fixtures-team-statistics.webp" width="300" alt="Match score and team statistics in the match centre"></a></td>
      <td><a href="#rankings-and-statistics"><img src="docs/demo/gallery/desktop/player-rankings.webp" width="245" alt="Player standings and points in the desktop rankings"></a></td>
    </tr>
  </tbody>
</table>

[Match centre walkthrough](docs/demo/match-centre.webp) · [Player walkthrough](docs/demo/przebieg-gracza.webp) · [Full gallery](#application-gallery) · [Run the demo](#run-the-demo)

### Follow the league race

Watch Liverpool, Barcelona and Arsenal move through the eight league matchdays. The chart keeps all 36 clubs in view. Select a matchday to see the results behind each change.

[![League positions across eight matchdays, with Liverpool, Barcelona and Arsenal highlighted](docs/demo/gallery/league-race.webp)](docs/demo/gallery/desktop/player-stats-league.webp)

### How a matchday works

- **Before kickoff**, open the active round from Home. Check recent form and reported absences, finish the missing picks, and save them in one batch. Browser drafts are restored after a reload for the same account and round.
- **During play**, follow the match timeline and see how a goal could change your points. The in-play ranking shows projected positions alongside official places.
- **After the round**, see how you did, compare several players in a duel, or compare revealed picks with the stored pre-match forecast where both are available.

### A round on a phone

These short walkthroughs use fictional fixtures in the running app. Guests can try the editor without registering. In a signed-in round, the first eight kickoffs close seven unpicked games and one saved score. The other eight games stay open.

| Try a prediction | See what is still open | Follow a match |
| --- | --- | --- |
| <img src="docs/demo/changes/guest-tour.webp" width="230" alt="Home, practice picks and the active season ranking"> | <img src="docs/demo/changes/round-progress-mobile.webp" width="230" alt="The editor separates saved predictions, missed games and remaining picks at kickoff"> | <img src="docs/demo/changes/match-tabs-mobile.webp" width="230" alt="A player checks team statistics and returns to the match timeline"> |

<table>
  <thead><tr><th>Player duel</th><th>In-play ranking</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-duel.webp"><img src="docs/demo/gallery/desktop/player-duel.webp" width="510" alt="Desktop comparison of several players in the same round"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-live-ranking.webp"><img src="docs/demo/gallery/mobile/player-live-ranking.webp" width="200" alt="Projected and official standings on a phone"></a></td>
    </tr>
  </tbody>
</table>

## Match centre

The finished-match panels follow the 2024/25 Paris Saint-Germain–Inter final. The match data and player portraits come from API-Football. Select a screenshot to see it at full size.

[Results](#finished-results) · [Match details](#match-details) · [Timeline](#match-timeline) · [Team statistics](#team-statistics) · [Player statistics](#player-statistics) · [Lineups](#lineups-and-formation) · [Squads and bench](#squads-and-bench) · [Club and player profiles](#club-and-player-profiles)

### Finished results

The completed-match filter shows final scores and keeps each result one click away from its details.

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-results.webp"><img src="docs/demo/gallery/desktop/fixtures-results.webp" width="510" alt="Finished results on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-results.webp"><img src="docs/demo/gallery/mobile/fixtures-results.webp" width="200" alt="Finished results on mobile"></a></td>
    </tr>
  </tbody>
</table>

### Match details

The match dialog shows both clubs, the status, and the half-time and regulation-time score. The match score stays visible when opening a different tab.

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-match-overview.webp"><img src="docs/demo/gallery/desktop/fixtures-match-overview.webp" width="510" alt="Match details on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-match-overview.webp"><img src="docs/demo/gallery/mobile/fixtures-match-overview.webp" width="200" alt="Match details on mobile"></a></td>
    </tr>
  </tbody>
</table>

### Match timeline

Goals, cards, assists, and substitutions in match order.

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-match-timeline.webp"><img src="docs/demo/gallery/desktop/fixtures-match-timeline.webp" width="510" alt="Match timeline on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-match-timeline.webp"><img src="docs/demo/gallery/mobile/fixtures-match-timeline.webp" width="200" alt="Match timeline on mobile"></a></td>
    </tr>
  </tbody>
</table>

### Team statistics

Compare possession, shots, corners, and other measures for the match and for each half where the provider supplies that data.

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-team-statistics.webp"><img src="docs/demo/gallery/desktop/fixtures-team-statistics.webp" width="510" alt="Team statistics on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-team-statistics.webp"><img src="docs/demo/gallery/mobile/fixtures-team-statistics.webp" width="200" alt="Team statistics on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>First-half statistics</strong> · Switch the period to compare the first and second halves.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-half-statistics.webp"><img src="docs/demo/gallery/desktop/fixtures-half-statistics.webp" width="510" alt="First-half statistics on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-half-statistics.webp"><img src="docs/demo/gallery/mobile/fixtures-half-statistics.webp" width="200" alt="First-half statistics on mobile"></a></td>
    </tr>
  </tbody>
</table>

### Player statistics

Switch teams and open a player for their rating and individual match numbers. Player portraits come from the shared football catalogue where available.

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-player-statistics.webp"><img src="docs/demo/gallery/desktop/fixtures-player-statistics.webp" width="510" alt="Player statistics on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-player-statistics.webp"><img src="docs/demo/gallery/mobile/fixtures-player-statistics.webp" width="200" alt="Player statistics on mobile"></a></td>
    </tr>
  </tbody>
</table>

### Lineups and formation

Both starting elevens share one pitch. Player markers show portraits, ratings, and match events where available.

<table>
  <thead><tr><th>Desktop · both teams</th><th>Phone · PSG</th><th>Phone · Inter</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-lineups.webp"><img src="docs/demo/gallery/desktop/fixtures-lineups.webp" width="460" alt="PSG and Inter lineups with player portraits on the desktop pitch"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-lineups.webp"><img src="docs/demo/gallery/mobile/fixtures-lineups.webp" width="170" alt="PSG player portraits and formation on a phone"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-lineups-away.webp"><img src="docs/demo/gallery/mobile/fixtures-lineups-away.webp" width="170" alt="Inter player portraits and formation on a phone"></a></td>
    </tr>
  </tbody>
</table>

### Squads and bench

Scroll below the pitch to read both starting squads and expand the bench.

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-lineup-squads.webp"><img src="docs/demo/gallery/desktop/fixtures-lineup-squads.webp" width="510" alt="Starting squad and bench lists on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-lineup-squads.webp"><img src="docs/demo/gallery/mobile/fixtures-lineup-squads.webp" width="200" alt="Starting squad and bench lists on mobile"></a></td>
    </tr>
  </tbody>
</table>

### Club and player profiles

Open a club from the standings to see its squad and coaches. Player profiles show season statistics, transfers, trophies and recorded absences where available.

<details>
<summary>Real Madrid and Kylian Mbappé</summary>

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr><td colspan="2"><strong>Club overview</strong> · Real Madrid's league-stage record and club information.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-club-profile.webp"><img src="docs/demo/gallery/desktop/fixtures-club-profile.webp" width="510" alt="Club overview on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-club-profile.webp"><img src="docs/demo/gallery/mobile/fixtures-club-profile.webp" width="200" alt="Club overview on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Club squad</strong> · Player portraits and the season roster.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-club-squad.webp"><img src="docs/demo/gallery/desktop/fixtures-club-squad.webp" width="510" alt="Club squad on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-club-squad.webp"><img src="docs/demo/gallery/mobile/fixtures-club-squad.webp" width="200" alt="Club squad on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Player career</strong> · Kylian Mbappé's clubs and recorded career data.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-player-career.webp"><img src="docs/demo/gallery/desktop/fixtures-player-career.webp" width="510" alt="Player career on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-player-career.webp"><img src="docs/demo/gallery/mobile/fixtures-player-career.webp" width="200" alt="Player career on mobile"></a></td>
    </tr>
  </tbody>
</table>

</details>

### Before kickoff

Open the match preview to check reported absences. These captures show the archived availability report for Real Madrid–Borussia Dortmund.

<table>
  <thead><tr><th>Desktop</th><th>Mobile</th></tr></thead>
  <tbody>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-match-preview.webp"><img src="docs/demo/gallery/desktop/fixtures-match-preview.webp" width="510" alt="Real Madrid and Borussia Dortmund availability on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-match-preview.webp"><img src="docs/demo/gallery/mobile/fixtures-match-preview.webp" width="200" alt="Real Madrid and Borussia Dortmund availability on mobile"></a></td>
    </tr>
  </tbody>
</table>

## Application gallery

[![LMuML home screen during live matches, with the player's place, the effect of the next goal and the live ranking](docs/demo/gallery/desktop/player-home.webp)](docs/demo/gallery/desktop/player-home.webp)

The gallery shows the same workflows on desktop and on a phone. Competition screens use historical API-Football data. The game replay includes two completed 18-match rounds and a third with open matches, a half-time score and settled picks. The Home and quick picks screens come from the portfolio demo season with fictional clubs. The participants and predictions are test data. The interface is in Polish.

[Matchday and predictions](#matchday-and-predictions) · [Fixtures and standings](#fixtures-and-standings) · [Rankings and statistics](#rankings-and-statistics) · [Account and accessibility](#account-and-accessibility) · [Administration](#administration)

### Matchday and predictions

Open the active round from Home, jump to the next missing score, and save the picks together. Edit a submitted pick any time before that match kicks off.

<details open>
<summary>Home, quick picks, and saved predictions</summary>

<table>
  <thead>
    <tr><th>Desktop</th><th>Mobile</th></tr>
  </thead>
  <tbody>
    <tr><td colspan="2"><strong>Home</strong> · The live place, what the next goal in each match would change, the remaining picks, and the latest round recap.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-home.webp"><img src="docs/demo/gallery/desktop/player-home.webp" width="510" alt="Home during live matches on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-home.webp"><img src="docs/demo/gallery/mobile/player-home.webp" width="200" alt="Home during live matches on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Quick picks</strong> · Open matches grouped by kickoff, with drafts shared between Home and My Predictions.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-quick-picks.webp"><img src="docs/demo/gallery/desktop/player-quick-picks.webp" width="510" alt="Quick picks on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-quick-picks.webp"><img src="docs/demo/gallery/mobile/player-quick-picks.webp" width="200" alt="Quick picks on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Save recovery</strong> · A session refresh keeps the edited score visible until the player confirms the save.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-recovery.webp"><img src="docs/demo/gallery/desktop/player-recovery.webp" width="510" alt="Save recovery on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-recovery.webp"><img src="docs/demo/gallery/mobile/player-recovery.webp" width="200" alt="Save recovery on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>My predictions</strong> · Match deadlines, missing-pick navigation, and batch save confirmation.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-predictions.webp"><img src="docs/demo/gallery/desktop/player-predictions.webp" width="510" alt="My predictions on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-predictions.webp"><img src="docs/demo/gallery/mobile/player-predictions.webp" width="200" alt="My predictions on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Private prediction history</strong> · Check when you saved or changed a pick in the selected round. These examples use a fictional demo account.</td></tr>
    <tr>
      <td><a href="docs/demo/changes/prediction-history-desktop.webp"><img src="docs/demo/changes/prediction-history-desktop.webp" width="510" alt="Desktop history showing a score corrected from 1–0 to 3–0"></a></td>
      <td><a href="docs/demo/changes/prediction-history-mobile.webp"><img src="docs/demo/changes/prediction-history-mobile.webp" width="200" alt="Private prediction history on a phone"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Restored draft</strong> · An unsaved score remains editable in the same round after reloading the page.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-draft.webp"><img src="docs/demo/gallery/desktop/player-draft.webp" width="510" alt="Restored draft on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-draft.webp"><img src="docs/demo/gallery/mobile/player-draft.webp" width="200" alt="Restored draft on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Next-goal scenarios</strong> · See what your saved pick would be worth after a goal for either team.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-next-goal.webp"><img src="docs/demo/gallery/desktop/player-next-goal.webp" width="510" alt="Next-goal scenarios on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-next-goal.webp"><img src="docs/demo/gallery/mobile/player-next-goal.webp" width="200" alt="Next-goal scenarios on mobile"></a></td>
    </tr>
  </tbody>
</table>

</details>

### Fixtures and standings

Browse the schedule, see qualification cutoffs in the league table, or switch to the knockout bracket. Open a club from the standings to see its squad, coaches and player histories.

<details>
<summary>Season schedule, league table, and knockout bracket</summary>

<table>
  <thead>
    <tr><th>Desktop</th><th>Mobile</th></tr>
  </thead>
  <tbody>
    <tr><td colspan="2"><strong>Season schedule</strong> · Grouped fixtures, search, and filters.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-schedule.webp"><img src="docs/demo/gallery/desktop/fixtures-schedule.webp" width="510" alt="Season schedule on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-schedule.webp"><img src="docs/demo/gallery/mobile/fixtures-schedule.webp" width="200" alt="Season schedule on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>League table</strong> · Club standings with qualification cutoffs.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-league-table.webp"><img src="docs/demo/gallery/desktop/fixtures-league-table.webp" width="510" alt="League table on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-league-table.webp"><img src="docs/demo/gallery/mobile/fixtures-league-table.webp" width="200" alt="League table on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Knockout bracket</strong> · Round progression and scores in individual legs.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/fixtures-knockout-bracket.webp"><img src="docs/demo/gallery/desktop/fixtures-knockout-bracket.webp" width="510" alt="Knockout bracket on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/fixtures-knockout-bracket.webp"><img src="docs/demo/gallery/mobile/fixtures-knockout-bracket.webp" width="200" alt="Knockout bracket on mobile"></a></td>
    </tr>
  </tbody>
</table>

</details>

### Rankings and statistics

The prediction charts use a local replay with 60 simulated players and 10,708 settled picks. The public view shows group accuracy. Sign in to see your own position history, streaks and playing style.

| Group accuracy | My position by round |
| --- | --- |
| [![Score accuracy and prediction trends](docs/demo/gallery/desktop/player-stats-overview.webp)](docs/demo/gallery/desktop/player-stats-overview.webp) | [![Personal ranking history and recent form](docs/demo/gallery/desktop/player-stats-personal.webp)](docs/demo/gallery/desktop/player-stats-personal.webp) |

Compare players by round or season, then explore player results, club progress and competition statistics. Regulation time plus stoppage time determines the points for each pick. Once revealed, picks stay locked even if kickoff moves. Cancelled matches and walkovers are excluded from scoring and prediction statistics. [Scoring and deadlines](docs/decisions/0007-prediction-score-and-deadline.md)

<details>
<summary>Leaderboards, revealed predictions, and charts</summary>

<table>
  <thead>
    <tr><th>Desktop</th><th>Mobile</th></tr>
  </thead>
  <tbody>
    <tr><td colspan="2"><strong>Rankings</strong> · Official positions, points and the latest round's contribution. Filters collapse on phones.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-rankings.webp"><img src="docs/demo/gallery/desktop/player-rankings.webp" width="510" alt="Rankings on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-rankings.webp"><img src="docs/demo/gallery/mobile/player-rankings.webp" width="200" alt="Rankings on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>In-play ranking</strong> · Projected places sit alongside the official classification.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-live-ranking.webp"><img src="docs/demo/gallery/desktop/player-live-ranking.webp" width="510" alt="In-play ranking on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-live-ranking.webp"><img src="docs/demo/gallery/mobile/player-live-ranking.webp" width="200" alt="In-play ranking on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Find an opponent</strong> · Filter the list by name to add another player to a comparison.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-search.webp"><img src="docs/demo/gallery/desktop/player-search.webp" width="510" alt="Find an opponent on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-search.webp"><img src="docs/demo/gallery/mobile/player-search.webp" width="200" alt="Find an opponent on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Player duel</strong> · Compare several players' picks and points from the same round.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-duel.webp"><img src="docs/demo/gallery/desktop/player-duel.webp" width="510" alt="Player duel on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-duel.webp"><img src="docs/demo/gallery/mobile/player-duel.webp" width="200" alt="Player duel on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Players and the model</strong> · Compare revealed picks with the stored pre-match forecast.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-model-comparison.webp"><img src="docs/demo/gallery/desktop/player-model-comparison.webp" width="510" alt="Players and the model on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-model-comparison.webp"><img src="docs/demo/gallery/mobile/player-model-comparison.webp" width="200" alt="Players and the model on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Round and player selection</strong> · Choose a completed round and find a participant.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-shared-selection.webp"><img src="docs/demo/gallery/desktop/player-shared-selection.webp" width="510" alt="Round and player selection on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-shared-selection.webp"><img src="docs/demo/gallery/mobile/player-shared-selection.webp" width="200" alt="Round and player selection on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Revealed player picks</strong> · A participant's predictions and points for a completed round.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-shared-picks.webp"><img src="docs/demo/gallery/desktop/player-shared-picks.webp" width="510" alt="Revealed player picks on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-shared-picks.webp"><img src="docs/demo/gallery/mobile/player-shared-picks.webp" width="200" alt="Revealed player picks on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Game statistics</strong> · Round-by-round results across the prediction game.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-stats-overview.webp"><img src="docs/demo/gallery/desktop/player-stats-overview.webp" width="510" alt="Game statistics on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-stats-overview.webp"><img src="docs/demo/gallery/mobile/player-stats-overview.webp" width="200" alt="Game statistics on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Personal statistics</strong> · Signed-in player's results and points by round.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-stats-personal.webp"><img src="docs/demo/gallery/desktop/player-stats-personal.webp" width="510" alt="Personal statistics on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-stats-personal.webp"><img src="docs/demo/gallery/mobile/player-stats-personal.webp" width="200" alt="Personal statistics on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Playing style</strong> · Compare your scoring patterns with the group and see where your predictions differ.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-profile-chart.webp"><img src="docs/demo/gallery/desktop/player-profile-chart.webp" width="510" alt="Playing style on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-profile-chart.webp"><img src="docs/demo/gallery/mobile/player-profile-chart.webp" width="200" alt="Playing style on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Season summary</strong> · See goals per match, clean sheets and how often both teams scored.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-stats-season.webp"><img src="docs/demo/gallery/desktop/player-stats-season.webp" width="510" alt="Season summary on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-stats-season.webp"><img src="docs/demo/gallery/mobile/player-stats-season.webp" width="200" alt="Season summary on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Team rankings</strong> · Sort the desktop table or choose a metric on mobile. Filter by home or away games.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-stats-teams.webp"><img src="docs/demo/gallery/desktop/player-stats-teams.webp" width="510" alt="Team rankings on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-stats-teams.webp"><img src="docs/demo/gallery/mobile/player-stats-teams.webp" width="200" alt="Team rankings on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Club progress</strong> · Track several clubs together and replay the table after each matchday.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/player-stats-league.webp"><img src="docs/demo/gallery/desktop/player-stats-league.webp" width="510" alt="Club progress on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/player-stats-league.webp"><img src="docs/demo/gallery/mobile/player-stats-league.webp" width="200" alt="Club progress on mobile"></a></td>
    </tr>
  </tbody>
</table>

</details>

### Account and accessibility

Account forms have optional password visibility and put errors beside the affected field. Open <strong>Konto</strong> (Account) and find <strong>Czytelność</strong> (Readability) for larger type, more room around controls and reduced motion.

<details>
<summary>Account screens, password reset, and comfort mode</summary>

<table>
  <thead>
    <tr><th>Desktop</th><th>Mobile</th></tr>
  </thead>
  <tbody>
    <tr><td colspan="2"><strong>Sign in</strong> · Remember a trusted device for 30 days or use an ordinary session with a 30-minute idle timeout.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/account-sign-in.webp"><img src="docs/demo/gallery/desktop/account-sign-in.webp" width="510" alt="Sign in on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/account-sign-in.webp"><img src="docs/demo/gallery/mobile/account-sign-in.webp" width="200" alt="Sign in on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Registration</strong> · New account form and required fields.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/account-registration.webp"><img src="docs/demo/gallery/desktop/account-registration.webp" width="510" alt="Registration on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/account-registration.webp"><img src="docs/demo/gallery/mobile/account-registration.webp" width="200" alt="Registration on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Forgot password</strong> · Request a reset link by email.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/account-password-recovery.webp"><img src="docs/demo/gallery/desktop/account-password-recovery.webp" width="510" alt="Forgot password on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/account-password-recovery.webp"><img src="docs/demo/gallery/mobile/account-password-recovery.webp" width="200" alt="Forgot password on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Set a new password</strong> · The form opened from a reset link delivered to the local test inbox.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/account-password-reset-form.webp"><img src="docs/demo/gallery/desktop/account-password-reset-form.webp" width="510" alt="Set a new password on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/account-password-reset-form.webp"><img src="docs/demo/gallery/mobile/account-password-reset-form.webp" width="200" alt="Set a new password on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Sign out everywhere</strong> · Confirm before ending every session, including the current one.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/account-devices.webp"><img src="docs/demo/gallery/desktop/account-devices.webp" width="510" alt="Sign out everywhere on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/account-devices.webp"><img src="docs/demo/gallery/mobile/account-devices.webp" width="200" alt="Sign out everywhere on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Signed-in profile</strong> · Account details, password changes and sign-out on this device or all devices.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/account-profile.webp"><img src="docs/demo/gallery/desktop/account-profile.webp" width="510" alt="Signed-in profile on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/account-profile.webp"><img src="docs/demo/gallery/mobile/account-profile.webp" width="200" alt="Signed-in profile on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Change password</strong> · Password change form for an authenticated player.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/account-change-password.webp"><img src="docs/demo/gallery/desktop/account-change-password.webp" width="510" alt="Change password on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/account-change-password.webp"><img src="docs/demo/gallery/mobile/account-change-password.webp" width="200" alt="Change password on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Readability settings</strong> · Comfort mode and the background motion setting.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/appearance-comfort-dialog.webp"><img src="docs/demo/gallery/desktop/appearance-comfort-dialog.webp" width="510" alt="Appearance dialog on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/appearance-comfort-dialog.webp"><img src="docs/demo/gallery/mobile/appearance-comfort-dialog.webp" width="200" alt="Appearance dialog on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Comfort mode in use</strong> · A larger-text reading view with more space between controls.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/appearance-comfort-view.webp"><img src="docs/demo/gallery/desktop/appearance-comfort-view.webp" width="510" alt="Comfort mode in use on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/appearance-comfort-view.webp"><img src="docs/demo/gallery/mobile/appearance-comfort-view.webp" width="200" alt="Comfort mode in use on mobile"></a></td>
    </tr>
  </tbody>
</table>

</details>

### Administration

Manage the active season, check import health, and publish rounds from a dedicated workspace.

<details>
<summary>Admin access, season controls, and round publication</summary>

<table>
  <thead>
    <tr><th>Desktop</th><th>Mobile</th></tr>
  </thead>
  <tbody>
    <tr><td colspan="2"><strong>Admin sign in</strong> · Dedicated access to administration.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-sign-in.webp"><img src="docs/demo/gallery/desktop/admin-sign-in.webp" width="510" alt="Admin sign in on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-sign-in.webp"><img src="docs/demo/gallery/mobile/admin-sign-in.webp" width="200" alt="Admin sign in on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>API-Football coverage</strong> · Inspect the request budget and missing match reports before starting a backfill.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-coverage.webp"><img src="docs/demo/gallery/desktop/admin-coverage.webp" width="510" alt="API-Football coverage on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-coverage.webp"><img src="docs/demo/gallery/mobile/admin-coverage.webp" width="200" alt="API-Football coverage on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Active season and synchronization</strong> · Current season selection and data sync status.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-season-and-sync.webp"><img src="docs/demo/gallery/desktop/admin-season-and-sync.webp" width="510" alt="Active season and synchronization on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-season-and-sync.webp"><img src="docs/demo/gallery/mobile/admin-season-and-sync.webp" width="200" alt="Active season and synchronization on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Round builder</strong> · Provider calendar dates and locally selected matchday blocks.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-round-builder.webp"><img src="docs/demo/gallery/desktop/admin-round-builder.webp" width="510" alt="Round builder on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-round-builder.webp"><img src="docs/demo/gallery/mobile/admin-round-builder.webp" width="200" alt="Round builder on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Season calendar</strong> · Filter matchday blocks by competition phase before adding them to a round.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-round-calendar.webp"><img src="docs/demo/gallery/desktop/admin-round-calendar.webp" width="510" alt="Season matchday calendar on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-round-calendar.webp"><img src="docs/demo/gallery/mobile/admin-round-calendar.webp" width="200" alt="Season matchday calendar on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Saved rounds</strong> · Previously published rounds and their match selections.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-saved-rounds.webp"><img src="docs/demo/gallery/desktop/admin-saved-rounds.webp" width="510" alt="Saved rounds on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-saved-rounds.webp"><img src="docs/demo/gallery/mobile/admin-saved-rounds.webp" width="200" alt="Saved rounds on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Active season confirmation</strong> · Review a season change before applying it.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-active-season-dialog.webp"><img src="docs/demo/gallery/desktop/admin-active-season-dialog.webp" width="510" alt="Active season confirmation on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-active-season-dialog.webp"><img src="docs/demo/gallery/mobile/admin-active-season-dialog.webp" width="200" alt="Active season confirmation on mobile"></a></td>
    </tr>
    <tr><td colspan="2"><strong>Round publication confirmation</strong> · Review the matchday selection before publishing.</td></tr>
    <tr>
      <td><a href="docs/demo/gallery/desktop/admin-publish-round-dialog.webp"><img src="docs/demo/gallery/desktop/admin-publish-round-dialog.webp" width="510" alt="Round publication confirmation on desktop"></a></td>
      <td><a href="docs/demo/gallery/mobile/admin-publish-round-dialog.webp"><img src="docs/demo/gallery/mobile/admin-publish-round-dialog.webp" width="200" alt="Round publication confirmation on mobile"></a></td>
    </tr>
  </tbody>
</table>

</details>

## Run the demo

**Explore without an account.** Start the read-only portfolio demo from the release images ([setup](deploy/demo/README.md)) and choose **Wypróbuj typowanie** (Try predictions) on Home. Practice picks stay in the current tab until reload and never affect the ranking.

**Save a prediction.** To register and persist picks in PostgreSQL, start the local rehearsal with Docker Compose from the repository root.

```sh
docker compose -f deploy/rehearsal/compose.yaml build
docker compose -f deploy/rehearsal/compose.yaml up --detach --wait
```

Open [localhost:8443](https://localhost:8443). The demo has an isolated database, fictional fixtures, and a local HTTPS certificate. Register an address under `example.test`, sign in, select **Moje typy** (My predictions), and save a score. The walkthrough covers local certificate trust and an automated end-to-end check. [Deployment rehearsal](docs/operations/rehearsal.md).

## Architecture

| Area | Responsibility |
| --- | --- |
| [`frontend/`](frontend/) | React, TypeScript, shadcn/ui, Zod contracts, and Chart.js |
| [`backend/`](backend/) | Java 25 and Spring Boot, JDBC queries, Flyway migrations, and the game rules |
| [`scripts/`](scripts/) | Local database setup, diagnostics, and scheduled API-Football import modes |
| [`e2e/`](e2e/) | Chrome journeys and concurrent prediction saves across kickoff |
| [`deploy/rehearsal/`](deploy/rehearsal/) | Flyway, demo data, and the application behind Caddy |

The API-Football worker batches requests and stores results in PostgreSQL under a separate database role. Spring publishes a revision over WebSocket after an import, and React fetches the updated data through REST. Redis caches the public fixture catalogue. Page visits read the stored football data without using the provider's request quota. [Architecture guide](docs/architecture.md) · [Architecture decisions](docs/decisions/README.md) · [Provider import plan](docs/planning/api-football-pro.md)

## Quality checks

[CI](.github/workflows/ci.yml) checks the frontend, Node scripts and backend with PostgreSQL and Redis in Testcontainers. It builds both release images and exercises them through Caddy over HTTPS and WSS.

- **Session recovery.** [The prediction editor tests](frontend/src/features/predictions/components/PublishedPredictionsPage.test.tsx) cover an expired CSRF token, a lost response and a different player signing in. The editor checks saved predictions before asking for another submission.
- **Kickoff under load.** In the [matchday test](docs/operations/rehearsal.md#matchday-test), 50 players submit 16 picks each. After eight games start, the API must reject 400 late edits and accept the other 400. The test compares every saved score and revision with PostgreSQL.
- **Live corrections.** A delayed batch can update one match without advancing the season’s latest observation time. A separate [fixture revision](docs/development/season-matches-api.md#aktualizacje-wyników) tells Redis and the browser when the catalogue has changed.
- **First visit.** [Local performance measurements](docs/development/home-performance.md) cover the guest home page, navigation requests and the cost of splitting the JavaScript bundle.

[Documentation index](docs/README.md)
