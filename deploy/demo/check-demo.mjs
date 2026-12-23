import assert from "node:assert/strict";
import { once } from "node:events";

const base = new URL(process.argv[2]);
assert.equal(base.protocol, "https:", "The demo must use HTTPS");
assert.equal(base.href, base.origin + "/", "Pass only the demo origin");

const season = "portfolio-2026";
const matchId = "30000000-0000-0000-0000-000000000001";
const firstRound = "50000000-0000-0000-0000-000000000001";

function request(path, options) {
  return fetch(new URL(path, base), {
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
    ...options,
  });
}

async function readJson(path) {
  const response = await request(path);
  assert.equal(response.status, 200, path);
  return response.json();
}

const front = await request("/");
assert.equal(front.headers.get("cache-control"), "no-cache");
assert.equal(front.status, 200);
assert.match(await front.text(), /<title>[^<]*LMuML/i);

const active = await readJson("/api/v1/seasons/active");
assert.equal(active.seasonCode, season, "This smoke test requires the fictional demo season");

const catalog = await readJson("/api/v1/seasons/" + season + "/matches");
assert.equal(catalog.matches.length, 13);
assert.equal(catalog.standings.rows.length, 8);
const { rounds } = await readJson("/api/v1/seasons/" + season + "/betting-rounds");
assert.equal(rounds.length, 3);
assert.equal(rounds[0].matches.length, 5);
assert.equal(rounds[0].matches.filter(({ status }) => status.state === "LIVE").length, 1);
assert.equal(rounds.find(({ id }) => id === firstRound).modelForecasts.length, 4);

const playerPath = "/api/v1/player";
const ranking = await readJson(playerPath + "/seasons/" + season + "/ranking");
assert.equal(ranking.entries.length, 6);
assert.equal(ranking.entries[0].points, 80);
assert.ok(ranking.entries.every((entry) => !entry.isCurrentPlayer));
assert.equal(ranking.projectedEntries.length, 6);
assert.ok(ranking.projectedEntries.some(({ position, officialPosition }) => position !== officialPosition));
assert.ok(ranking.projectedEntries.every(({ isCurrentPlayer }) => !isCurrentPlayer));
const picks = await readJson(playerPath + "/betting-rounds/" + firstRound + "/players-predictions");
assert.equal(picks.players.length, 6);

const matchPath = "/api/v1/matches/" + matchId;
const [events, statistics, lineups, players] = await Promise.all(
  ["/events", "/statistics", "/lineups", "/player-statistics"].map((suffix) => readJson(matchPath + suffix)),
);
assert.equal(events.events.length, 6);
assert.equal(statistics.home.shotsTotal, 15);
assert.equal(lineups.home.starters.length, 11);
assert.equal(lineups.away.starters.length, 11);
assert.ok(players.home.some(({ rating }) => rating > 8));

const socketUrl = new URL("/api/v1/season-updates", base);
socketUrl.protocol = "wss:";
const socket = new WebSocket(socketUrl, { headers: { Origin: base.origin } });
try {
  await once(socket, "open", { signal: AbortSignal.timeout(5_000) });
  const message = once(socket, "message", { signal: AbortSignal.timeout(5_000) });
  socket.send(JSON.stringify({ type: "subscribe", seasonCode: season }));
  const [{ data }] = await message;
  assert.deepEqual(JSON.parse(data), {
    type: "fixtures",
    fixturesCapturedAt: catalog.fixturesCapturedAt,
    fixturesRevision: catalog.fixturesRevision,
    standingsCapturedAt: catalog.standings.capturedAt,
  });
} finally {
  socket.close();
}

const session = await request(playerPath + "/session");
assert.equal(session.status, 200);
assert.equal(session.headers.get("x-lmuml-read-only"), "true");
assert.equal((await session.json()).authenticated, false);
const blocked = [
  ["/api/admin/session", "GET"],
  ["/actuator/health", "GET"],
  [playerPath + "/register", "POST"],
  [playerPath + "/login", "POST"],
  [playerPath + "/betting-rounds/" + firstRound + "/predictions", "POST"],
  [playerPath + "/betting-rounds/" + firstRound + "/predictions/" + matchId, "DELETE"],
];
for (const [path, method] of blocked) {
  assert.equal((await request(path, { method })).status, 403, method + " " + path);
}

console.log("Portfolio demo passed HTTPS, WSS, game data, match details, and the write restrictions.");
