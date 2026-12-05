"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const axeSource = require("axe-core").source;

const baseUrl = process.env.DARKSPOT_BASE_URL || "http://127.0.0.1:3000";
const profilePath = process.env.DARKSPOT_PROFILE_PATH || "";
const reportDir = path.join(process.cwd(), "qa-reports");
const screenshotDir = path.join(reportDir, "screenshots");
const report = {
  target: baseUrl,
  checks: [],
  viewports: [],
  buttonAudit: [],
  browserErrors: [],
  accessibility: { violations: [], passes: 0, incomplete: 0 },
  profile: { status: "not-configured", note: "No profile route exists in the current repository." }
};

function check(name, passed, details = "") {
  report.checks.push({ name, passed, details });
  console.log(`${passed ? "PASS" : "FAIL"}  ${name}${details ? " — " + details : ""}`);
  if (!passed) process.exitCode = 1;
}

function rectOf(element) {
  const rect = element.getBoundingClientRect();
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    right: Math.round(rect.right),
    bottom: Math.round(rect.bottom)
  };
}

(async () => {
  let browser;
  try {
    fs.mkdirSync(screenshotDir, { recursive: true });

    const health = await fetch(`${baseUrl}/health`);
    const healthBody = await health.json();
    check("Health endpoint", health.status === 200 && healthBody.ok === true, JSON.stringify(healthBody));

    browser = await chromium.launch({ headless: true });
    const viewports = [
      { name: "small-mobile", width: 360, height: 800 },
      { name: "mobile", width: 390, height: 844 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "desktop", width: 1365, height: 900 }
    ];

    let mobilePage;
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
      page.on("pageerror", error => report.browserErrors.push(error.message));
      page.on("console", message => {
        if (message.type() === "error") report.browserErrors.push(message.text());
      });

      const response = await page.goto(`${baseUrl}/voice.html`, { waitUntil: "networkidle" });
      check(`Voice page loads at ${viewport.width}px`, Boolean(response && response.status() === 200));

      const metrics = await page.evaluate(() => {
        const main = document.querySelector("main");
        const buttons = [...document.querySelectorAll("button")];
        const fields = [...document.querySelectorAll("input")];
        return {
          viewport: { width: window.innerWidth, height: window.innerHeight },
          document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
          main: main ? (() => {
            const r = main.getBoundingClientRect();
            return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
          })() : null,
          buttons: buttons.map(button => {
            const r = button.getBoundingClientRect();
            const style = getComputedStyle(button);
            return {
              text: button.innerText.trim(),
              disabled: button.disabled,
              x: Math.round(r.x), y: Math.round(r.y),
              width: Math.round(r.width), height: Math.round(r.height),
              fontSize: style.fontSize
            };
          }),
          fields: fields.map(field => {
            const r = field.getBoundingClientRect();
            return { id: field.id, x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
          })
        };
      });

      const noOverflow = metrics.document.width <= metrics.viewport.width;
      check(`No horizontal overflow at ${viewport.width}px`, noOverflow,
        `document ${metrics.document.width}px / viewport ${metrics.viewport.width}px`);

      const buttonsInside = metrics.buttons.every(button =>
        button.x >= 0 && button.x + button.width <= viewport.width && button.width > 0 && button.height > 0
      );
      check(`Buttons stay inside viewport at ${viewport.width}px`, buttonsInside);
      report.viewports.push({ ...viewport, ...metrics, noOverflow, buttonsInside });

      for (const button of metrics.buttons) {
        report.buttonAudit.push({
          viewport: viewport.name,
          text: button.text,
          width: button.width,
          height: button.height,
          meets44pxTouchTarget: button.height >= 44 && button.width >= 44
        });
      }

      await page.screenshot({
        path: path.join(screenshotDir, `voice-${viewport.name}.png`),
        fullPage: true,
        animations: "disabled"
      });

      if (viewport.name === "mobile") mobilePage = page;
      else await page.close();
    }

    if (mobilePage) {
      check("Page title", (await mobilePage.title()).includes("Dark-Spot"));
      check("Main heading", await mobilePage.getByRole("heading", { name: /تماس صوتی/ }).count() === 1);
      check("Name field has label", await mobilePage.getByLabel("نام نمایشی").count() === 1);
      check("Room field has label", await mobilePage.getByLabel("کد اتاق").count() === 1);
      check("Join control exists", await mobilePage.getByRole("button", { name: "ورود به تماس" }).count() === 1);
      check("Microphone starts disabled", await mobilePage.getByRole("button", { name: "بی‌صدا کردن میکروفن" }).isDisabled());
      check("Leave starts disabled", await mobilePage.getByRole("button", { name: "خروج از تماس" }).isDisabled());

      await mobilePage.getByRole("button", { name: "ورود به تماس" }).click();
      const validationText = await mobilePage.locator("#status").innerText();
      check("Join button validates required fields", validationText.includes("نام و کد اتاق"));

      await mobilePage.addScriptTag({ content: axeSource });
      const axe = await mobilePage.evaluate(async () => window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }
      }));
      report.accessibility.passes = axe.passes.length;
      report.accessibility.incomplete = axe.incomplete.length;
      report.accessibility.violations = axe.violations.map(item => ({
        id: item.id,
        impact: item.impact,
        description: item.description,
        help: item.help,
        nodes: item.nodes.map(node => ({ target: node.target, summary: node.failureSummary }))
      }));
      check("axe-core WCAG 2.1 A/AA audit", axe.violations.length === 0,
        axe.violations.length ? axe.violations.map(v => v.id).join(", ") : `${axe.passes.length} checks passed`);

      await mobilePage.close();
    }

    if (profilePath) {
      const profilePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const profileResponse = await profilePage.goto(new URL(profilePath, baseUrl).toString(), { waitUntil: "domcontentloaded" });
      if (profileResponse && profileResponse.status() === 200) {
        const form = profilePage.locator('[data-testid="profile-form"]');
        const exists = await form.count() === 1;
        report.profile.status = exists ? "found" : "route-found-form-contract-missing";
        check("Profile page exposes [data-testid=profile-form]", exists);
        if (exists) {
          const fields = await form.locator("input, textarea, select").count();
          const submit = await form.locator('button[type="submit"], input[type="submit"]').count();
          check("Profile form has editable fields", fields > 0, `${fields} fields`);
          check("Profile form has submit control", submit === 1, `${submit} submit controls`);
        }
      } else {
        report.profile.status = "route-not-found";
        check("Configured profile route exists", false, profilePath);
      }
      await profilePage.close();
    }

    check("No browser JavaScript errors", report.browserErrors.length === 0, report.browserErrors.join(" | "));
  } catch (error) {
    report.checks.push({ name: "QA runner", passed: false, details: error.stack || error.message });
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(path.join(reportDir, "ui-audit.json"), JSON.stringify(report, null, 2));
    console.log(`Reports saved to ${reportDir}`);
  }
})();
