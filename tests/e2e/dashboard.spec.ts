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
  const logo = page.getByRole("img", { name: "LogDrishti", exact: true });
  await expect(logo).toHaveAttribute("src", /log-drishti-dark\.svg$/);
  await expect.poll(() => logo.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute("href", /log-drishti-mark\.svg$/);
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(logo).toHaveAttribute("src", /log-drishti\.svg$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => logo.evaluate((element) => (element as HTMLImageElement).currentSrc)).toMatch(/log-drishti-mark\.svg$/);
  await page.setViewportSize({ width: 1280, height: 720 });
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

test("authenticated workspace displays scoped logs and switches projects", async ({
  page,
}) => {
  const org = "a9c97531-6276-4382-a3c0-02b27780cf89",
    project = "0b51dfe8-90cc-495c-a132-cd9753e53920";
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/auth/config")
      ? { registrationMode: "public", github: false }
      : path.endsWith("/auth/me")
        ? { id: "user", name: "Developer", email: "test@example.com" }
        : path.endsWith("/organizations")
          ? [{ id: org, name: "My workspace", role: "owner" }]
          : path.endsWith("/projects")
            ? [
                {
                  id: project,
                  name: "B2B API",
                  role: "owner",
                  retention_days: 7,
                },
              ]
            : path.endsWith("/logs")
              ? [
                  {
                    cursor: "1",
                    received_at: new Date().toISOString(),
                    payload: {
                      timestamp: new Date().toISOString(),
                      level: "error",
                      service: "api",
                      environment: "production",
                      source: "console",
                      message: "Database connection failed",
                    },
                  },
                ]
              : path.endsWith("/keys")
                ? []
                : null;
    if (path.endsWith("/stream"))
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: ": connected\n\n",
      });
    return route.fulfill({ status: 200, json: data });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Live logs" })).toBeVisible();
  await expect(page.getByRole("img", { name: "LogDrishti", exact: true })).toBeVisible();
  await expect(page.getByText("Database connection failed")).toBeVisible();
  await page.getByRole("button", { name: "API keys" }).click();
  await expect(
    page.getByRole("heading", { name: "API keys", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Create an ingestion key" }),
  ).toBeVisible();
});

test("sign-in uses the dark library wordmark", async ({ page }) => {
  await page.route("**/api/v1/auth/config", (route) =>
    route.fulfill({ status: 200, json: { registrationMode: "public", github: false } }),
  );
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401, json: { error: "Unauthorized" } }),
  );
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({ status: 401, json: { error: "Unauthorized" } }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const logo = page.getByRole("img", { name: "LogDrishti", exact: true });
  await expect(logo).toHaveAttribute("src", /log-drishti-dark\.svg$/);
  await expect.poll(() => logo.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});
