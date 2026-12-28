import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("./node_modules/impeccable/cli/bin/cli.js", import.meta.url));
const scan = spawnSync(process.execPath, [cli, "detect", "--json", "frontend/src"], {
  cwd: new URL("../", import.meta.url),
  encoding: "utf8",
  env: { ...process.env, DO_NOT_TRACK: "1" },
});
if (scan.stderr) process.stderr.write(scan.stderr);
if (scan.error) throw scan.error;
// Exit 2 means findings. An incomplete scan (exit 1) must stop the workflow.
if (![0, 2].includes(scan.status)) process.exit(scan.status ?? 1);
const findings = JSON.parse(scan.stdout);
const output = new URL("../.local/ui-audit/", import.meta.url);
mkdirSync(output, { recursive: true });
writeFileSync(new URL("impeccable.json", output), scan.stdout);
console.log("Impeccable — liczba uwag:", findings.length);
for (const item of findings) {
  console.log(`[${item.severity}] ${item.file}:${item.line}  ${item.name}`);
}
