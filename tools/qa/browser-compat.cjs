"use strict";

const { chromium, firefox, webkit } = require("playwright");

const baseUrl = process.env.DARKSPOT_BASE_URL || "http://127.0.0.1:3000";
const engines = [
  ["Chromium", chromium],
  ["Firefox", firefox],
  ["WebKit", webkit]
];

(async () => {
  let failed = false;
  for (const [name, engine] of engines) {
    let browser;
    try {
      browser = await engine.launch({ headless: true });
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      const response = await page.goto(baseUrl + "/voice.html", { waitUntil: "domcontentloaded" });
      const result = await page.evaluate(() => ({
        title: document.title,
        direction: document.documentElement.dir,
        rtc: typeof RTCPeerConnection === "function",
        mediaDevices: Boolean(navigator.mediaDevices)
      }));
      const passed = response?.status() === 200 &&
        result.title.includes("Dark-Spot") &&
        result.direction === "rtl" &&
        result.rtc &&
        errors.length === 0;
      console.log(`${passed ? "PASS" : "FAIL"} ${name}: ${JSON.stringify({ ...result, errors })}`);
      if (!passed) failed = true;
    } catch (error) {
      failed = true;
      console.error(`FAIL ${name}: ${error.message}`);
    } finally {
      if (browser) await browser.close();
    }
  }
  if (failed) process.exitCode = 1;
})();
