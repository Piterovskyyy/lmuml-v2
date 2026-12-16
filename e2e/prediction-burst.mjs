import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { createRehearsalPlayer } from "../scripts/check-rehearsal.mjs";

const playerCount = 50;
const matchCount = 16;
const earlyCount = 8;
const predictionsPath =
  "/betting-rounds/50000000-0000-0000-0000-000000000001/predictions";

async function preparePlayers(origin) {
  // Password hashing is setup, not part of the measured save requests.
  const players = [];
  for (let i = 0; i < playerCount; i += 2) {
    const pair = await Promise.all(
      [i, i + 1].map(async (index) => ({
        ...(await createRehearsalPlayer(origin, "Load " + (index + 1))),
        index,
        saved: new Map(),
      })),
    );
    players.push(...pair);
  }
  return players;
}

function submission(player, matches, wave) {
  return matches.map(({ id, homeTeam, awayTeam }, index) => ({
    matchId: id,
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    expectedRevision: player.saved.get(id)?.revision ?? null,
    homeGoals: (player.index + index + wave) % 7,
    awayGoals: (Math.floor(player.index / 7) + wave) % 8,
  }));
}

async function submit(player, predictions) {
  const started = performance.now();
  const response = await player.playerRequest(predictionsPath, {
    method: "POST",
    headers: {
      "X-CSRF-TOKEN": player.authenticatedToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ predictions }),
  });
  const result = await response.json();
  return { ...result, duration: performance.now() - started };
}

function remember(player, submitted, saved) {
  assert.equal(saved.matchId, submitted.matchId);
  assert.equal(saved.homeGoals, submitted.homeGoals);
  assert.equal(saved.awayGoals, submitted.awayGoals);
  assert.match(saved.revision, /^[0-9a-f-]{36}$/i);
  assert.notEqual(saved.revision, submitted.expectedRevision);
  player.saved.set(saved.matchId, saved);
}

async function burst(players, matches, wave, kickoff, locked) {
  const started = performance.now();
  const timings = await Promise.all(
    players.map(async (player) => {
      const predictions = submission(player, matches, wave);
      const result = await submit(player, predictions);
      const offset = Date.parse(result.serverNow) - kickoff;
      assert.ok(
        locked ? offset >= 0 : offset < 0,
        "Outside target wave, server offset in ms: " + offset,
      );
      assert.deepEqual(
        result.rejected,
        predictions
          .slice(0, locked)
          .map(({ matchId }) => ({ matchId, reason: "LOCKED" })),
      );
      assert.equal(result.saved.length, matchCount - locked);
      result.saved.forEach((saved, index) =>
        remember(player, predictions[locked + index], saved),
      );
      return { duration: result.duration, offset };
    }),
  );
  const times = timings.map((t) => t.duration).sort((a, b) => a - b);
  const offsets = timings.map((t) => t.offset);
  const percentile = (p) => Math.ceil(times[Math.ceil(times.length * p) - 1]);
  console.log("Save wave", wave, {
    batches: times.length,
    saved: times.length * (matchCount - locked),
    locked: times.length * locked,
    p50ms: percentile(0.5),
    p95ms: percentile(0.95),
    maxMs: percentile(1),
    totalMs: Math.ceil(performance.now() - started),
    serverOffsetMs: [Math.min(...offsets), Math.max(...offsets)],
  });
}

// Two edits based on the same saved version must never silently overwrite one another.
async function concurrentEdits(player, match) {
  const edits = [4, 5].map((wave) => submission(player, [match], wave));
  const results = await Promise.all(
    edits.map((batch) => submit(player, batch)),
  );
  const winner = results.findIndex((r) => r.saved.length === 1);
  assert.notEqual(winner, -1);
  const conflict = results[1 - winner];
  assert.deepEqual(conflict.saved, []);
  assert.deepEqual(conflict.rejected, [
    { matchId: match.id, reason: "PREDICTION_CHANGED" },
  ]);
  assert.deepEqual(results[winner].rejected, []);
  remember(player, edits[winner][0], results[winner].saved[0]);
  console.log("Concurrent edits: one save, one version conflict.");
}

async function verifyScores(players, sql) {
  const stored = JSON.parse(
    sql(`
    SELECT json_agg(json_build_object(
      'player', p.display_name, 'matchId', t.match_id, 'homeGoals', t.home_goals,
      'awayGoals', t.away_goals, 'revision', t.revision
    )) FROM lmuml.player_predictions t JOIN lmuml.players p ON p.id=t.player_id
    WHERE p.display_name LIKE 'Load %'`),
  );
  assert.equal(stored.length, playerCount * matchCount);
  const rows = new Map(
    stored.map(({ player, ...score }) => [player + "/" + score.matchId, score]),
  );
  await Promise.all(
    players.map(async (player) => {
      const { predictions } = await (
        await player.playerRequest(predictionsPath)
      ).json();
      assert.equal(predictions.length, matchCount);
      assert.equal(player.saved.size, matchCount);
      for (const { matchId, homeGoals, awayGoals, revision } of predictions) {
        const expected = player.saved.get(matchId);
        assert.deepEqual({ matchId, homeGoals, awayGoals, revision }, expected);
        const key = "Load " + (player.index + 1) + "/" + matchId;
        assert.deepEqual(rows.get(key), expected);
        rows.delete(key);
      }
    }),
  );
  assert.equal(rows.size, 0);
  console.log(
    "Verified",
    stored.length,
    "scores and revisions in the API and PostgreSQL.",
  );
}

export async function testKickoff({ origin, sql }, openBeforeKickoff) {
  const players = await preparePlayers(origin);
  const rounds = await fetch(
    origin + "/api/v1/seasons/rehearsal-2026/betting-rounds",
    { signal: AbortSignal.timeout(5000) },
  );
  assert.equal(rounds.status, 200);
  const { matches } = (await rounds.json()).rounds[0];
  matches.sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt));
  assert.equal(matches.length, matchCount);
  assert.equal(matches[0].homeTeam.name, "FC Północ");
  assert.equal(matches[earlyCount].homeTeam.name, "Klub 17");

  // One fixed database deadline. Keep NS even after kickoff to test the time rule alone.
  const deadline = Number(
    sql(`
    WITH moved AS (
      UPDATE lmuml.matches SET kickoff_at = date_trunc('milliseconds',CURRENT_TIMESTAMP)
        + CASE WHEN api_football_id <= 8008 THEN interval '10 seconds' ELSE interval '90 minutes' END
      WHERE api_football_id = 7001 OR api_football_id BETWEEN 8002 AND 8016
      RETURNING kickoff_at
    )
    SELECT (extract(epoch FROM min(kickoff_at))*1000)::bigint FROM moved`),
  );
  await openBeforeKickoff();
  await burst(players, matches, 1, deadline, 0);
  await wait(Math.min(10_000, Math.max(0, deadline - Date.now() - 3000)));
  await burst(players, matches, 2, deadline, 0);
  await wait(Math.min(10_000, Math.max(0, deadline - Date.now() + 250)));
  await burst(players, matches, 3, deadline, earlyCount);
  await concurrentEdits(players[0], matches[earlyCount]);
  await verifyScores(players, sql);
}
