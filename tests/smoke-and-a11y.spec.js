const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

test("server health endpoint responds", async ({ request }) => {
  const response = await request.get("/health");
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(body).toMatchObject({ ok: true, service: "dark-spot", voice: true });
});

test("voice page exposes the expected controls", async ({ page }) => {
  await page.goto("/voice.html");
  await expect(page).toHaveTitle(/Dark-Spot/);
  await expect(page.getByRole("heading", { name: "تماس صوتی Dark-Spot" })).toBeVisible();
  await expect(page.getByLabel("نام نمایشی")).toBeVisible();
  await expect(page.getByLabel("کد اتاق")).toBeVisible();
  await expect(page.getByRole("button", { name: "ورود به تماس" })).toBeVisible();
});

test("voice page fits common mobile and desktop widths", async ({ page }) => {
  await page.goto("/voice.html");
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth
    }));
    expect(dimensions.content, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
  }
});

test("@a11y voice page has no serious or critical automated accessibility violations", async ({ page }) => {
  await page.goto("/voice.html");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const severe = results.violations.filter(item => ["serious", "critical"].includes(item.impact));
  expect(
    severe.map(item => ({ id: item.id, impact: item.impact, description: item.description, nodes: item.nodes.length })),
    "Review serious/critical axe-core findings in the Playwright report"
  ).toEqual([]);
});
