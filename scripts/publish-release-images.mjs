import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const [namespace, gitCommit, runId, attempt, workflowRun, flywayVersion, output] =
  process.argv.slice(2);

if (
  !namespace ||
  !/^[0-9a-f]{40}$/.test(gitCommit) ||
  !/^[1-9]\d*$/.test(runId) ||
  !/^[1-9]\d*$/.test(attempt) ||
  !workflowRun ||
  !/^\d+(\.\d+)*$/.test(flywayVersion) ||
  !output
) {
  throw new Error(
    "Usage: node scripts/publish-release-images.mjs <registry/namespace> <commit> <run-id> <attempt> <workflow-url> <flyway-version> <output>",
  );
}

const backendImage = "lmuml-backend:rehearsal";
const frontendImage = "lmuml-web:rehearsal";
const releaseTag = "sha-" + gitCommit + "-" + runId + "-" + attempt;

function docker(...args) {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

for (const image of [backendImage, frontendImage]) {
  const revision = docker(
    "image",
    "inspect",
    "--format",
    '{{index .Config.Labels "org.opencontainers.image.revision"}}',
    image,
  ).trim();
  if (revision !== gitCommit) {
    throw new Error(image + " was not built for commit " + gitCommit);
  }
}

function pushImage(image, repository) {
  const tag = repository + ":" + releaseTag;
  docker("image", "tag", image, tag);
  const pushOutput = docker("image", "push", tag);
  process.stderr.write(pushOutput);
  const digest = pushOutput.match(/: digest: (sha256:[0-9a-f]{64}) size: \d+\s*$/)?.[1];
  if (!digest) {
    throw new Error("Docker did not report a registry digest for " + tag);
  }
  return repository + "@" + digest;
}

const manifest = {
  schemaVersion: 1,
  gitCommit,
  workflowRun,
  flywayVersion,
  images: {
    backend: pushImage(backendImage, namespace + "-backend"),
    frontend: pushImage(frontendImage, namespace + "-web"),
  },
};

writeFileSync(output, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
