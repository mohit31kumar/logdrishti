import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const origin = "http://127.0.0.1:8765/logdrishti/";
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
    colorScheme: "light",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await page.locator(".hero").waitFor();
  assert.match(await page.title(), /LogDrishti/);
  async function checkLogo(selector) {
    const logo = page.locator(selector);
    assert.equal(await logo.isVisible(), true, selector);
    await page.waitForFunction((sel) => { const image = document.querySelector(sel); return image?.complete && image.naturalWidth > 0; }, selector);
    assert.equal(await page.locator(".brand img:visible").count(), 1);
  }
  await checkLogo(".brand-logo-light");
  assert.match(await page.locator('link[rel="icon"]').first().getAttribute("href"), /log-drishti-mark\.svg$/);
  const routes = await page.locator("#sidebar a").evaluateAll((links) =>
    links.map((link) => link.href),
  );
  assert.ok(routes.length >= 20);
  for (const route of routes) {
    const response = await page.goto(route);
    assert.equal(response.status(), 200, route);
    assert.equal(await page.locator("main h1").count(), 1, route);
    assert.equal(await page.locator("#sidebar a[aria-current=page]").count(), 1, route);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route);
    await checkLogo(".brand-logo-light");
  }

  await page.goto(origin);
  await page.locator("#doc-search").fill("redaction");
  assert.ok((await page.locator("#search-results a").count()) > 0);
  await page.locator("#search-results a").first().click();
  assert.equal(await page.locator("main h1").count(), 1);

  await page.goto(origin + "quickstart.html");
  await page.locator(".copy-button").first().click();
  await page.waitForFunction(() => document.querySelector(".copy-button").textContent === "Copied");
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /git clone/);
  await page.locator("#theme-toggle").click();
  const theme = await page.locator("html").getAttribute("data-theme");
  assert.equal(theme, "dark");
  await checkLogo(".brand-logo-dark");
  await page.reload();
  assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
  await checkLogo(".brand-logo-dark");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + "sdks/node.html");
  assert.equal(await page.locator("#sidebar").isVisible(), false);
  await checkLogo(".brand-mark-dark");
  await page.locator("#theme-toggle").click();
  await checkLogo(".brand-mark-light");
  await page.locator("#menu-button").click();
  assert.equal(await page.locator("#sidebar").isVisible(), true);
  await page.locator("#menu-button").click();
  assert.equal(await page.locator("#sidebar").isVisible(), false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Mobile layout overflows");
  assert.deepEqual(errors, []);
  console.log("Documentation browser smoke passed: every page, search, clipboard, theme, mobile menu, project base path.");
} finally {
  await browser.close();
}
