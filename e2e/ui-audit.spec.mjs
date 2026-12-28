import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { playRound } from "./browser.mjs";
import { withMatchdayStack } from "./stack.mjs";

test("Typowanie, korekta, historia i miejsca gracza", async ({ browser }, info) => {
  const views = [];
  const observe = async (page, state) => {
    const { width } = page.viewportSize();
    const name = `${width}-${state}`;
    await test.step(name, async () => {
      await page.evaluate(async () => { await document.fonts.ready; });
      if (state === "typowanie" || state === "zapis") {
        // Chrome may scroll to the focused input or the save bar. Compare the
        // same match at the same position, without changing the comfort check.
        await page.mouse.move(0, 0);
        await page.locator("[data-prediction-match]").first().evaluate(async match => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          match.scrollIntoView({ block: "center", behavior: "instant" });
        });
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(overflow, name).toBeLessThanOrEqual(1);
      const image = await page.screenshot({ animations: "disabled", caret: "hide" });
      await info.attach(name, { body: image, contentType: "image/png" });
      expect.soft(image).toMatchSnapshot(`${name}.png`, { maxDiffPixelRatio: 0.001 });
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      const ids = violations.map(v => `${v.id} (${v.nodes.length})`).join(", ");
      views.push(`| ${name} | ${Math.max(0, overflow)} px | ${ids || "brak zgłoszeń"} |`);
      if (violations.length) {
        info.annotations.push({ type: "axe", description: `${name}: ${ids}` });
        await info.attach(`${name}-axe.json`, {
          body: JSON.stringify(violations, null, 2), contentType: "application/json",
        });
      }
    });
  };

  try {
    await withMatchdayStack(async stack => {
      // Keep kickoff times stable when comparing two revisions on the same day.
      stack.sql("UPDATE lmuml.matches SET kickoff_at = CURRENT_DATE + interval '30 days 19 hours' WHERE api_football_id = 7001");
      stack.sql(readFileSync(new URL("./round.sql", import.meta.url), "utf8"));
      const sessions = [];
      for (const width of [360, 768, 1440]) {
        const { page } = await playRound(browser, stack.origin, width, observe);
        sessions.push(page);
      }
      // Settle a fixture only after all three players have saved real predictions.
      stack.sql(`UPDATE lmuml.matches SET kickoff_at = CURRENT_TIMESTAMP - interval '3 hours',
        provider_status = 'FT', home_goals = 3, away_goals = 0, fulltime_home = 3, fulltime_away = 0
        WHERE api_football_id = 7001`);
      for (const page of sessions) {
        await page.goto(stack.origin + "/#ranking");
        const places = page.getByRole("region", { name: "Twoje miejsca" });
        const sorts = places.getByRole("button", { name: /^Sortuj według/ });
        await expect(sorts).toHaveCount(3);
        await observe(page, "ranking");
        await sorts.last().click();
        await expect(sorts.last()).toHaveAttribute("aria-pressed", "true");
        await places.getByRole("button", { name: "Pokaż mnie" }).click();
        await expect(page.getByRole("row", { name: new RegExp(`Gracz ${page.viewportSize().width}`) })).toBeFocused();
        await page.context().close();
      }
    }, { build: true });
  } finally {
    const output = new URL("../.local/ui-audit/", import.meta.url);
    mkdirSync(output, { recursive: true });
    const summary = [
      "# LMuML v2 · audyt UI", "",
      `Zarejestrowano ${views.length}/16 stanów. Chrome, dane z jednorazowej bazy.`, "",
      "| Widok | Przepełnienie | Reguła axe i liczba elementów |", "| --- | ---: | --- |",
      ...views, "", "Wynik testu i dowody znajdziesz w [raporcie Playwright](report/index.html).",
      "Ocena axe obejmuje tylko reguły automatyczne.",
    ];
    writeFileSync(new URL("summary.md", output), summary.join("\n") + "\n");
  }
});
