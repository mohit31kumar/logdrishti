import { test, expect } from "@playwright/test";
test("overview reports infrastructure and toggles theme", async ({ page }) => {
  await page.route("**/api/v1/health/ready", (route) =>
    route.fulfill({
      status: 200,
      json: { status: "ready", database: true, redis: true },
    }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Platform overview" }),
  ).toBeVisible();
  await expect(page.getByText("Connected", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(
    page.getByRole("button", { name: "Switch to dark theme" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Switch to dark theme" }),
  ).toBeVisible();
});
test("degraded readiness is displayed accurately", async ({ page }) => {
  await page.route("**/api/v1/health/ready", (route) =>
    route.fulfill({
      status: 503,
      json: { status: "not-ready", database: false, redis: true },
    }),
  );
  await page.goto("/");
  await expect(page.getByText("Unavailable", { exact: true })).toBeVisible();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
});
