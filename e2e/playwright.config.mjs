import { defineConfig } from "@playwright/test";

export default defineConfig({
  testMatch: "ui-audit.spec.mjs",
  timeout: 360_000,
  workers: 1,
  outputDir: "../.local/ui-audit/results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "../.local/ui-audit/report", open: "never" }],
  ],
  snapshotPathTemplate: "../.local/ui-audit/baseline/{arg}{ext}",
  use: { channel: "chrome" },
});
