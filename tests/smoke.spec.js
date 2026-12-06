const { test, expect } = require("@playwright/test");

test("server health endpoint responds", async ({ request }) => {
  const response = await request.get("/health");
  expect(response.ok()).toBeTruthy();
  await expect(response.json()).resolves.toMatchObject({
    ok: true,
    service: "dark-spot",
    voice: true
  });
});

test("voice page loads and exposes its main controls", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Dark-Spot/);
  await expect(page.getByRole("heading", { name: "تماس صوتی Dark-Spot" })).toBeVisible();
  await expect(page.getByLabel("نام نمایشی")).toBeVisible();
  await expect(page.getByLabel("کد اتاق")).toBeVisible();
  await expect(page.getByRole("button", { name: "ورود به تماس" })).toBeVisible();
  await expect(page.getByRole("button", { name: "بی‌صدا کردن میکروفن" })).toBeDisabled();
});

test("voice page fits a narrow mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/voice.html");
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});
