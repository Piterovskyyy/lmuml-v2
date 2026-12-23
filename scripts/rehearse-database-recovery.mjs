import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, rmdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { fileURLToPath } from "node:url";
import { readRehearsalProgress, saveRehearsalPrediction } from "./check-rehearsal.mjs";

const composeFile = fileURLToPath(new URL("../deploy/rehearsal/compose.yaml", import.meta.url));
const sourceDatabase = "lmuml_test";
const restoredDatabase = "lmuml_recovered";
const admin = "rehearsal_admin";
const containerArchive = "/tmp/lmuml-recovery.dump";

function compose(project, database, ...args) {
  return execFileSync("docker", ["compose", "-p", project, "-f", composeFile, ...args], {
    env: {
      ...process.env,
      LMUML_REHEARSAL_DATABASE: database,
      LMUML_REHEARSAL_HTTPS_PORT: "0",
    },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    timeout: 120_000,
    windowsHide: true,
  }).trim();
}

function query(project, database, sql) {
  return compose(
    project,
    database,
    "exec",
    "-T",
    "postgres",
    "psql",
    "-X",
    "-v",
    "ON_ERROR_STOP=1",
    "-At",
    "-U",
    admin,
    "-d",
    database,
    "-c",
    sql,
  );
}

function databaseState(project, database) {
  return JSON.parse(
    query(
      project,
      database,
      `
    SELECT json_build_object(
      'players', (SELECT count(*) FROM lmuml.players),
      'predictions', (SELECT count(*) FROM lmuml.player_predictions),
      'flywayVersion', (
        SELECT version FROM lmuml.flyway_schema_history
        WHERE success AND version IS NOT NULL
        ORDER BY installed_rank DESC LIMIT 1
      )
    )
  `,
    ),
  );
}

async function run() {
  assert.equal(process.argv.length, 2, "Usage: node scripts/rehearse-database-recovery.mjs");
  assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, "0", "TLS verification is required.");
  const suffix = randomUUID().slice(0, 8);
  const source = "lmuml-recovery-source-" + suffix;
  const target = "lmuml-recovery-target-" + suffix;
  const dir = mkdtempSync(join(tmpdir(), "lmuml-recovery-"));
  const archive = join(dir, "lmuml.dump");
  const ca = join(dir, "caddy-ca.crt");
  const defaultCertificates = getCACertificates("default");

  function rehearsalOrigin(project, database) {
    const binding = compose(project, database, "port", "web", "443");
    const port = binding.match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port, "Expected a loopback HTTPS port for the rehearsal.");
    rmSync(ca, { force: true });
    compose(project, database, "cp", "web:/data/caddy/pki/authorities/local/root.crt", ca);
    setDefaultCACertificates([...defaultCertificates, readFileSync(ca, "utf8")]);
    return "https://localhost:" + port;
  }

  try {
    console.log("Starting a fresh rehearsal with fictional fixtures.");
    compose(
      source,
      sourceDatabase,
      "up",
      "--no-build",
      "--detach",
      "--wait",
      "--wait-timeout",
      "90",
    );
    const origin = rehearsalOrigin(source, sourceDatabase);
    const credentials = await saveRehearsalPrediction(origin);
    const observedSaveTime = new Date().toISOString();
    const settled = query(
      source,
      sourceDatabase,
      `
      UPDATE lmuml.matches
      SET kickoff_at = CURRENT_TIMESTAMP - interval '2 hours',
          provider_status = 'FT', home_goals = 2, away_goals = 1,
          fulltime_home = 2, fulltime_away = 1
      WHERE id = (SELECT match_id FROM lmuml.player_predictions)
    `,
    );
    assert.equal(settled, "UPDATE 1");
    const expectedProgress = await readRehearsalProgress(origin, credentials);
    // The second account will close *after* the backup. Only its immutable ID leaves the source.
    const closedId = randomUUID();
    query(source, sourceDatabase, `
      INSERT INTO lmuml.players (id, email, display_name, password_hash)
      SELECT '${closedId}', 'closure@example.test', 'Recovery closure', password_hash FROM lmuml.players
    `);
    const expectedDatabase = databaseState(source, sourceDatabase);
    assert.equal(expectedDatabase.players, 2);
    assert.equal(expectedDatabase.predictions, 1);
    assert.match(expectedDatabase.flywayVersion, /^\d+(\.\d+)*$/);

    const backupStarted = performance.now();
    compose(
      source,
      sourceDatabase,
      "exec",
      "-T",
      "postgres",
      "pg_dump",
      "--format=custom",
      "--username=" + admin,
      "--dbname=" + sourceDatabase,
      "--file=" + containerArchive,
    );
    compose(source, sourceDatabase, "cp", "postgres:" + containerArchive, archive);
    console.log(
      "Backed up " +
        statSync(archive).size +
        " bytes in " +
        ((performance.now() - backupStarted) / 1_000).toFixed(2) +
        " s.",
    );

    const close = `SELECT lmuml.close_player(id, credential_version) FROM lmuml.players WHERE id = '${closedId}'`;
    assert.equal(query(source, sourceDatabase, close), "t");
    const restoreStarted = performance.now();
    compose(
      target,
      restoredDatabase,
      "up",
      "--detach",
      "--wait",
      "--wait-timeout",
      "90",
      "postgres",
    );
    compose(
      target,
      restoredDatabase,
      "exec",
      "-T",
      "postgres",
      "createdb",
      "-U",
      admin,
      "--template=template0",
      restoredDatabase,
    );
    compose(target, restoredDatabase, "cp", archive, "postgres:" + containerArchive);
    compose(
      target,
      restoredDatabase,
      "exec",
      "-T",
      "postgres",
      "pg_restore",
      "--list",
      containerArchive,
    );
    compose(
      target,
      restoredDatabase,
      "exec",
      "-T",
      "postgres",
      "pg_restore",
      "--single-transaction",
      "--exit-on-error",
      "--username=" + admin,
      "--dbname=" + restoredDatabase,
      containerArchive,
    );
    assert.deepEqual(databaseState(target, restoredDatabase), expectedDatabase);

    // Replay later closures before starting any process that can accept logins.
    const inaccessible = `SELECT closed_at IS NOT NULL AND email IS NULL AND password_hash IS NULL
      FROM lmuml.players WHERE id = '${closedId}'`;
    assert.equal(query(target, restoredDatabase, inaccessible), "f");
    assert.equal(query(target, restoredDatabase, close), "t");
    assert.equal(query(target, restoredDatabase, inaccessible), "t");
    assert.equal(query(target, restoredDatabase, close), "f");
    console.log("Replayed a post-backup closure before reopening the restored database.");

    // Start the application on the restored database without running seed or Flyway.
    compose(
      target,
      restoredDatabase,
      "up",
      "--no-build",
      "--no-deps",
      "--detach",
      "--wait",
      "--wait-timeout",
      "90",
      "redis",
      "backend",
      "web",
    );
    const recovered = await readRehearsalProgress(
      rehearsalOrigin(target, restoredDatabase),
      credentials,
    );
    assert.deepEqual(recovered, expectedProgress);
    console.log(
      "Recovered the account, its 2:1 prediction and 10 ranking points with Flyway V" +
        expectedDatabase.flywayVersion +
        " in " +
        ((performance.now() - restoreStarted) / 1_000).toFixed(2) +
        " s.",
    );
    console.log("Observed save time of the recovered prediction: " + observedSaveTime);
  } finally {
    for (const [project, database] of [
      [target, restoredDatabase],
      [source, sourceDatabase],
    ]) {
      try {
        compose(project, database, "down", "--volumes");
      } catch {
        console.error("Could not clean up rehearsal project " + project);
        process.exitCode = 1;
      }
    }
    rmSync(archive, { force: true });
    rmSync(ca, { force: true });
    rmdirSync(dir);
  }
}

try {
  await run();
} catch (error) {
  console.error(
    "Database recovery failed. " +
      error.message +
      (error.cause?.code ? " (" + error.cause.code + ")" : ""),
  );
  process.exitCode = 1;
}
