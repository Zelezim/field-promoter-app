import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.SHOT_URL || "http://127.0.0.1:4173";
const out = "docs/screenshots";
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome-stable",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on("pageerror", (error) => {
  console.error("PAGEERROR", error);
  process.exitCode = 1;
});

await page.goto(base, { waitUntil: "domcontentloaded" });
await page.evaluate(async () => {
  const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
  await Promise.all(regs.map((reg) => reg.unregister()));
  const keys = await caches.keys();
  await Promise.all(keys.map((key) => caches.delete(key)));
});

async function shot(name) {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("wrote", name);
}

await page.goto(`${base}/?reset=1&lang=en`, { waitUntil: "networkidle" });
await page.getByTestId("persona-promo_camila").waitFor();
await shot("login");

await page.goto(`${base}/?reset=1&lang=en&as=promo_camila#/agenda`, { waitUntil: "networkidle" });
await page.getByTestId("agenda").waitFor();
await page.screenshot({ path: `${out}/agenda.png`, fullPage: true });
console.log("wrote agenda");

await page.getByTestId("score-store_serra_clara").click();
await page.getByTestId("score-dialog").waitFor();
await shot("score");
await page.getByRole("button", { name: "Close" }).click();

// Ad-hoc "Add client" sheet.
await page.getByTestId("adhoc-open").click();
await page.getByTestId("adhoc-dialog").waitFor();
await page.getByTestId("adhoc-results").locator(".pick:not([disabled])").first().click();
await shot("adhoc");
await page.keyboard.press("Escape");

await page.getByTestId("stop-store_serra_clara").click();
await page.getByTestId("visit").waitFor();
await page.getByTestId("checkin-demo").click();
await page.locator('input[data-action="qty"]').first().fill("12");
await page.locator('input[data-action="qty"]').first().blur();
await page.locator('[data-action="price-toggle"]').first().click();
await page.locator('input[data-action="price"]').first().fill("1790");
await page.locator('input[data-action="price"]').first().blur();
await page.locator('[data-action="price-tag"]').first().click();
await page.locator('[data-action="batch-add"]').first().click();
await page.locator('[data-action="batch-reason"]').first().click();
await page.locator('[data-action="note-demo"]').first().click();
await page.getByTestId("batch-register").click();
await page.getByRole("button", { name: "Use sample shelf" }).first().click();
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: `${out}/visit-fields.png`, fullPage: true });
console.log("wrote visit-fields");
await page.getByTestId("run-audit").click();
await page.getByTestId("audit-result").waitFor();
await page.evaluate(() => window.scrollTo(0, 0));
await shot("visit");
await page.getByTestId("audit-panel").screenshot({ path: `${out}/audit.png` });
console.log("wrote audit");
await page.getByTestId("complete").click();
await page.getByText("Visit completed").waitFor();
await page.goto(`${base}/?lang=en&as=promo_camila#/agenda`, { waitUntil: "networkidle" });
await page.getByText("1 of 7 visits done today").waitFor();

await page.goto(`${base}/?reset=1&lang=en&as=manager_renata#/dashboard`, { waitUntil: "networkidle" });
await page.getByTestId("dashboard").waitFor();
await shot("dashboard");
await page.getByTestId("tab-prices").click();
await shot("prices");
await page.getByTestId("tab-coverage").click();
await page.locator(".pin-btn").first().click();
await page.getByTestId("map-dialog").waitFor();
await page.screenshot({ path: `${out}/checkin-map.png` });
console.log("wrote checkin-map");
await page.keyboard.press("Escape");
await page.getByTestId("tab-summary").click();
await page.getByTestId("theme-toggle").click();
await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
await shot("dashboard-dark");
await page.getByTestId("theme-toggle").click();
await page.waitForFunction(() => document.documentElement.dataset.theme === "light");

await page.goto(`${base}/?reset=1&lang=pt&as=promo_camila#/agenda`, { waitUntil: "networkidle" });
await page.getByTestId("agenda").waitFor();
await shot("agenda-pt");

await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${base}/?reset=1&lang=pt&as=manager_renata#/delivery`, { waitUntil: "networkidle" });
await page.getByTestId("delivery").waitFor();
const plan0 = page.getByTestId("plan-0");
const plan1 = page.getByTestId("plan-1");
await plan0.locator('[data-action="dl-truck"]').nth(0).click();
await plan1.locator('[data-action="dl-truck"]').nth(1).click();
await plan0.locator('input[data-action="dl-sector"]').nth(0).check();
await plan1.locator('[data-action="dl-all"]').click();
await plan0.locator('[data-action="dl-optimize"]').click();
await plan1.locator('[data-action="dl-optimize"]').click();
await page.evaluate(() => window.scrollTo(0, 0));
await shot("delivery");
await page.evaluate(() => { delete navigator.share; });
await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
await plan0.locator('[data-action="dl-share"]').click();
const routeLink = await plan0.locator(".share-link a").getAttribute("href");
await page.setViewportSize({ width: 820, height: 900 });
await page.goto(routeLink, { waitUntil: "networkidle" });
await page.getByTestId("shared-route").waitFor();
await shot("delivery-route");

const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
phone.on("pageerror", (error) => {
  console.error("PAGEERROR", error);
  process.exitCode = 1;
});
await phone.goto(`${base}/?reset=1&lang=en&as=promo_camila#/agenda`, { waitUntil: "networkidle" });
await phone.getByTestId("agenda").waitFor();
await phone.screenshot({ path: `${out}/agenda-mobile.png` });
console.log("wrote agenda-mobile");
await phone.close();

await browser.close();
