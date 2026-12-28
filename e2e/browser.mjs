import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const first = "FC Północ — KS Południe";
const later = "Klub 17 — Klub 18";

export async function playRound(browser, origin, width, observe) {
  // The disposable Caddy CA is trusted by Node, but not installed in the browser profile.
  const context = await browser.newContext({
    locale: "pl-PL",
    ignoreHTTPSErrors: true,
    viewport: { width, height: 844 },
    isMobile: width < 600,
    hasTouch: width < 600,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  // Exercise the compatibility path on mobile and the native APIs on desktop.
  if (width < 600) {
    await page.addInitScript(() => {
      delete AbortSignal.any;
      delete AbortSignal.timeout;
      delete URLSearchParams.prototype.size;
    });
  }
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const card = (name) => page.getByRole("article", { name, exact: true });
  const goals = (name) => card(name).getByRole("textbox");
  const email = "ui-" + randomUUID() + "@example.test";
  const password = randomUUID();

  await page.goto(origin + "/#konto");
  await button("Rejestracja").waitFor();
  await observe?.(page, "konto");
  await button("Rejestracja").click();
  await page.getByLabel("Adres e-mail", { exact: true }).fill(email);
  await page.getByLabel("Nazwa gracza", { exact: true }).fill("Gracz " + width);
  await page.getByLabel("Hasło", { exact: true }).fill(password);
  await page.getByRole("checkbox", { name: /Potwierdzam/ }).check();
  await button("Załóż konto").click();
  await page.getByText(/Konto zostało utworzone/).waitFor();
  await page.getByLabel("Hasło", { exact: true }).fill(password);
  await button("Zaloguj się").click();
  await button("Wyloguj się").waitFor();
  await page.getByRole("link", { name: "Moje typy", exact: true }).click();

  if (width < 600) {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => localStorage.setItem("lmuml.comfort.v1", "true"));
    await page.reload();
    await button("Następny typ").click();
    await page.keyboard.type("2");
    const active = page.locator("[data-prediction-match]:focus-within");
    await active.waitFor();
    const bar = await page.locator(".prediction-save-bar").boundingBox();
    const label = await active
      .locator(".prediction-team-label")
      .first()
      .boundingBox();
    assert.ok(
      label.y >= bar.y + bar.height,
      "The save bar must not cover the team name",
    );
    assert.ok(bar.height < 120, "Compact save bar exceeds the available space");
    console.log(
      "320 px: comfort mode, visible team, save bar",
      bar.height,
      "px",
    );
    await page.keyboard.press("Backspace");
    await observe?.(page, "komfort");
    await page.evaluate(() =>
      localStorage.setItem("lmuml.comfort.v1", "false"),
    );
    await page.setViewportSize({ width, height: 844 });
    await page.reload();
  }

  const saves = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/predictions"))
      saves.push(r.postDataJSON().predictions.length);
  });
  await goals(first).first().fill("1");
  await goals(first).last().fill("0");
  await observe?.(page, "typowanie");
  const roundUrl = page.url();
  const details = card(first).getByRole("button", { name: /^Szczegóły meczu/ });
  const dialog = page.getByRole("dialog");
  await details.click();
  await dialog.waitFor();
  await observe?.(page, "szczegoly");
  if (width < 600) {
    await verifyShortMatchDialog(page, dialog);
    await page.setViewportSize({ width, height: 844 });
  }
  await page.goBack();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(page.url(), roundUrl);
  assert.equal(await goals(first).first().inputValue(), "1");
  await page.goForward();
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(() => !history.state?.matchDialog);
  assert.equal(page.url(), roundUrl);
  console.log(width, "px: match details Back, Forward and Escape preserve the draft");
  await goals(later).first().fill("2");
  await goals(later).last().fill("1");
  await button("Zapisz typy (2)").click();
  await page.getByText("Zapisano teraz: 2.", { exact: true }).waitFor();
  const correction = goals(first).first();
  if (width < 600) await correction.tap();
  else await correction.click();
  await page.keyboard.type("3");
  assert.equal(await correction.inputValue(), "3");
  await button("Zapisz typy (1)").click();
  await page.getByText("Zapisano teraz: 1.", { exact: true }).waitFor();
  await observe?.(page, "zapis");
  assert.deepEqual(saves, [2, 1]);
  await page.reload();
  assert.equal(await goals(first).first().inputValue(), "3");
  assert.equal(await goals(first).last().inputValue(), "0");
  assert.equal(await goals(later).first().inputValue(), "2");
  await button("Historia typów").click();
  const historyList = dialog.getByRole("list", { name: "Zmiany typów" });
  await historyList.waitFor();
  const changes = historyList.getByRole("listitem");
  assert.equal(await changes.count(), 3);
  assert.match(await changes.first().innerText(), /Zmieniono/);
  assert.match(await changes.first().innerText(), /3 : 0/);
  assert.ok(await historyList.evaluate((list) => list.scrollWidth <= list.clientWidth));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  console.log(width, "px: personal history shows both saves and the correction");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  console.log(width, "px: sign-up, login, batch save, edit, reload OK");

  return {
    page,
    async verifyAccountClosure() {
      await page.goto(origin + "/#konto");
      await button("Usuń konto").click();
      const currentPassword = dialog.getByLabel("Obecne hasło", { exact: true });
      await currentPassword.fill("wrong-password");
      const confirm = dialog.getByRole("button", { name: "Usuń konto na zawsze" });
      await confirm.click();
      await dialog.getByText("Obecne hasło jest nieprawidłowe.").waitFor();
      await currentPassword.fill(password);
      await confirm.click();
      await page.getByText(/Konto zostało usunięte/).waitFor();
      await page.reload();
      await button("Zaloguj się").waitFor();
      assert.deepEqual(errors, []);
      console.log(width, "px: wrong password rejected, account removed and signed out");
    },
    async verifyDuel() {
      const url = new URL(page.url());
      url.hash = "pojedynek";
      await page.goto(url.href);
      await page.getByRole("combobox", { name: "Dodaj gracza" }).click();
      await page.getByRole("searchbox").fill("Load 37");
      await page.getByRole("option", { name: "Load 37", exact: true }).click();
      const group = page.getByRole("list", { name: "Wybrani gracze" });
      await group.getByText("Load 37", { exact: true }).waitFor();
      const players = await group.getByRole("listitem").allTextContents();
      assert.equal(players.length, 3);
      await page.reload();
      await group.waitFor();
      assert.deepEqual(await group.getByRole("listitem").allTextContents(), players);
      assert.deepEqual(errors, []);
      console.log(width, "px: three-player duel preserved after reload");
    },
    async openBeforeKickoff() {
      await page.reload();
      assert.equal(await goals(first).first().inputValue(), "3");
      assert.ok(await goals(first).first().isEditable());
    },
    async verifyRescheduledLock() {
      await page.reload();
      await card(first)
        .getByText(/Typy zostały już ujawnione/)
        .waitFor();
      assert.equal(await goals(first).count(), 0);
      assert.ok(await goals(later).first().isEditable());
      assert.deepEqual(errors, []);
      console.log(width, "px: a new kickoff does not reopen a revealed pick");
    },
    async verifyLock() {
      await card(first).getByText("3 : 0", { exact: true }).waitFor();
      assert.equal(await goals(first).count(), 0);
      assert.equal(
        await page.getByText("Typowanie zamknięte", { exact: true }).count(),
        8,
      );
      assert.equal(await goals(later).last().inputValue(), "1");
      assert.ok(await goals(later).first().isEditable());
      assert.deepEqual(errors, []);
      console.log(
        width,
        "px: eight matches locked without a reload, later score editable OK",
      );
    },
  };
}

async function verifyShortMatchDialog(page, dialog) {
  const score = dialog.locator(".match-scoreboard strong");
  const portraitSize = await score.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  await page.setViewportSize({ width: 640, height: 304 });
  await page.waitForFunction(() => {
    const modal = document.querySelector(".match-dialog");
    return modal && modal.clientHeight <= innerHeight && modal.scrollHeight > modal.clientHeight;
  });
  const result = await dialog.evaluate((node) => {
    const size = parseFloat(getComputedStyle(node.querySelector(".match-scoreboard strong")).fontSize);
    node.scrollTop = node.scrollHeight;
    const close = node.querySelector(".dialog-close-icon");
    const { x, y, width, height } = close.getBoundingClientRect();
    const target = document.elementFromPoint(x + width / 2, y + height / 2);
    return { size, scrollTop: node.scrollTop, closeVisible: close.contains(target) };
  });
  assert.ok(result.size < portraitSize, "Scoreboard must shrink in landscape");
  assert.ok(result.scrollTop > 0, "The whole match dialog must scroll on short screens");
  assert.ok(result.closeVisible, "Close button must remain accessible at the end of the dialog");
}
