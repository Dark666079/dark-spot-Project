const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

test("voice page has no serious accessibility violations", async ({ page }) => {
  await page.goto("/voice.html");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  const serious = results.violations.filter(item =>
    item.impact === "critical" || item.impact === "serious"
  );
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
});
