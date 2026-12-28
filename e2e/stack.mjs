import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { devNull } from "node:os";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { fileURLToPath } from "node:url";

const composeFile = fileURLToPath(
  new URL("../deploy/rehearsal/compose.yaml", import.meta.url),
);

// This test owns its database and accepts no external base URL.
export async function withMatchdayStack(run, { build = false } = {}) {
  const name = "lmuml-matchday-" + randomUUID().slice(0, 12);
  const trust = getCACertificates("default");
  const compose = (...args) =>
    execFileSync(
      "docker",
      [
        "compose",
        "--env-file",
        devNull,
        "-p",
        name,
        "-f",
        composeFile,
        ...args,
      ],
      {
        env: {
          ...process.env,
          LMUML_REHEARSAL_DATABASE: "lmuml_test",
          LMUML_REHEARSAL_HTTPS_PORT: "0",
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "inherit"],
        timeout: 150_000,
        windowsHide: true,
      },
    ).trim();
  const sql = (statement) =>
    compose(
      "exec",
      "-T",
      "postgres",
      "psql",
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "rehearsal_admin",
      "-d",
      "lmuml_test",
      "-c",
      statement,
    );

  assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, "0");
  console.log("Test stack:", name);
  try {
    if (build) compose("build", "web", "backend");
    compose("up", "--detach", "--no-build", "--wait", "--wait-timeout", "100");
    const port = compose("port", "web", "443").match(
      /^127\.0\.0\.1:(\d+)$/,
    )?.[1];
    assert.ok(port, "The test gateway must use a loopback port");
    const ca = compose(
      "exec",
      "-T",
      "web",
      "cat",
      "/data/caddy/pki/authorities/local/root.crt",
    );
    setDefaultCACertificates([...trust, ca]);
    assert.equal(sql("SELECT count(*) FROM lmuml.players"), "0");
    assert.equal(
      sql("SELECT count(*) FROM lmuml.seasons WHERE code='rehearsal-2026'"),
      "1",
    );
    return await run({ origin: "https://localhost:" + port, sql });
  } finally {
    setDefaultCACertificates(trust);
    compose("down", "--volumes", "--timeout", "5");
  }
}
