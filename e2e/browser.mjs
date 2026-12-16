import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const first = "FC Północ — KS Południe";
const later = "Klub 17 — Klub 18";

export async function playRound(browser, origin, width) {
  // The disposable Caddy CA is trusted by Node, but not installed in the browser profile.
  const page = await browser.newPage({
    locale: "pl-PL",
    ignoreHTTPSErrors: true,
    viewport: { width, height: 844 },
    isMobile: width < 600,
    hasTouch: width < 600,
  });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const card = (name) => page.getByRole("article", { name, exact: true });
  const goals = (name) => card(name).getByRole("textbox");
  const email = "ui-" + randomUUID() + "@example.test";
  const password = randomUUID();

  await page.goto(origin + "/#konto");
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

  const saves = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/predictions"))
      saves.push(r.postDataJSON().predictions.length);
  });
  await goals(first).first().fill("1");
  await goals(first).last().fill("0");
  await goals(later).first().fill("2");
  await goals(later).last().fill("1");
  await button("Zapisz typy (2)").click();
  await page.getByText("Zapisane typy: 2.", { exact: true }).waitFor();
  await goals(first).first().fill("3");
  await button("Zapisz typy (1)").click();
  await page.getByText("Zapisane typy: 1.", { exact: true }).waitFor();
  assert.deepEqual(saves, [2, 1]);
  await page.reload();
  assert.equal(await goals(first).first().inputValue(), "3");
  assert.equal(await goals(first).last().inputValue(), "0");
  assert.equal(await goals(later).first().inputValue(), "2");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  console.log(width, "px: sign-up, login, batch save, edit, reload OK");

  return {
    async openBeforeKickoff() {
      await page.reload();
      assert.equal(await goals(first).first().inputValue(), "3");
      assert.ok(await goals(first).first().isEditable());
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
