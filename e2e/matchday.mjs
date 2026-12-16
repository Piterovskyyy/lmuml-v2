import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { playRound } from "./browser.mjs";
import { testKickoff } from "./prediction-burst.mjs";
import { withMatchdayStack } from "./stack.mjs";

await withMatchdayStack(async (stack) => {
  stack.sql(readFileSync(new URL("./round.sql", import.meta.url), "utf8"));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const mobile = await playRound(browser, stack.origin, 390);
    const desktop = await playRound(browser, stack.origin, 1440);
    await testKickoff(stack, () =>
      Promise.all([mobile.openBeforeKickoff(), desktop.openBeforeKickoff()]),
    );
    await Promise.all([mobile.verifyLock(), desktop.verifyLock()]);
  } finally {
    await browser.close();
  }
});
