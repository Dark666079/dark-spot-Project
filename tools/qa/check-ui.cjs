"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const axeSource = require("axe-core").source;

const baseUrl = process.env.DARKSPOT_BASE_URL || "http://127.0.0.1:3000";
const reportDir = path.join(process.cwd(), "qa-reports");
const reportPath = path.join(reportDir, "ui-audit.json");
const report = {
  target: baseUrl,
  checks: [],
  browserErrors: [],
  accessibility: { violations: [], passes: 0, incomplete: 0 }
};

function check(name, passed, details = "") {
  report.checks.push({ name, passed, details });
  console.log(`${passed ? "PASS" : "FAIL"}  ${name}${details ? " — " + details : ""}`);
  if (!passed) process.exitCode = 1;
}

(async () => {
  let browser;
  try {
    const health = await fetch(`${baseUrl}/health`);
    const healthBody = await health.json();
    check("Health endpoint", health.status === 200 && healthBody.ok === true, JSON.stringify(healthBody));

    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on("pageerror", error => report.browserErrors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") report.browserErrors.push(message.text());
    });

    const response = await page.goto(`${baseUrl}/voice.html`, { waitUntil: "networkidle" });
    check("Voice page loads", response && response.status() === 200);
    check("Page title", (await page.title()).includes("Dark-Spot"));
    check("Main heading", await page.getByRole("heading", { name: /تماس صوتی/ }).count() === 1);
    check("Name field has label", await page.getByLabel("نام نمایشی").count() === 1);
    check("Room field has label", await page.getByLabel("کد اتاق").count() === 1);
    check("Join control exists", await page.getByRole("button", { name: "ورود به تماس" }).count() === 1);
    check("Microphone starts disabled", await page.getByRole("button", { name: "بی‌صدا کردن میکروفن" }).isDisabled());
    check("Leave starts disabled", await page.getByRole("button", { name: "خروج از تماس" }).isDisabled());

    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check("Mobile layout has no horizontal overflow (390px)", !mobileOverflow);

    await page.setViewportSize({ width: 1365, height: 900 });
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check("Desktop layout has no horizontal overflow (1365px)", !desktopOverflow);

    await page.addScriptTag({ content: axeSource });
    const axe = await page.evaluate(async () => window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }
    }));
    report.accessibility.passes = axe.passes.length;
    report.accessibility.incomplete = axe.incomplete.length;
    report.accessibility.violations = axe.violations.map(item => ({
      id: item.id,
      impact: item.impact,
      description: item.description,
      help: item.help,
      nodes: item.nodes.map(node => ({
        target: node.target,
        summary: node.failureSummary
      }))
    }));
    check("axe-core WCAG 2.1 A/AA audit", axe.violations.length === 0,
      axe.violations.length ? axe.violations.map(v => v.id).join(", ") : `${axe.passes.length} checks passed`);

    check("No browser JavaScript errors", report.browserErrors.length === 0, report.browserErrors.join(" | "));
  } catch (error) {
    report.checks.push({ name: "QA runner", passed: false, details: error.stack || error.message });
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`Report saved to ${reportPath}`);
  }
})();
