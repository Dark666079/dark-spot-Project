"use strict";

const { chromium } = require("playwright");

const baseUrl = process.env.DARKSPOT_BASE_URL || "http://127.0.0.1:3000";
const timeoutMs = 30000;

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required"
    ]
  });
  const contexts = [];
  try {
    const pages = [];
    for (const name of ["QA-A", "QA-B"]) {
      const context = await browser.newContext({ permissions: ["microphone"] });
      contexts.push(context);
      const page = await context.newPage();
      await page.addInitScript(() => {
        const NativePeerConnection = window.RTCPeerConnection;
        window.__darkSpotPeerConnections = [];
        window.RTCPeerConnection = class extends NativePeerConnection {
          constructor(configuration) {
            // Local-only ICE keeps this CI test deterministic; it does not test TURN or carrier NAT.
            super({ ...(configuration || {}), iceServers: [] });
            window.__darkSpotPeerConnections.push(this);
          }
        };
      });
      page.on("pageerror", error => console.error(name + " page error:", error.message));
      await page.goto(baseUrl + "/voice.html", { waitUntil: "domcontentloaded" });
      await page.locator("#name").fill(name);
      await page.locator("#room").fill("webrtc-ci-room");
      pages.push(page);
    }

    await pages[0].locator("#join").click();
    await pages[0].locator("#status").waitFor({ state: "visible" });
    await pages[1].locator("#join").click();

    for (let index = 0; index < pages.length; index += 1) {
      await pages[index].waitForFunction(
        () => window.__darkSpotPeerConnections?.some(pc => pc.connectionState === "connected"),
        null,
        { timeout: timeoutMs }
      );
    }

    for (let index = 0; index < pages.length; index += 1) {
      await pages[index].waitForFunction(
        () => window.__darkSpotPeerConnections.some(pc =>
          pc.getReceivers().some(receiver => receiver.track?.kind === "audio")
        ),
        null,
        { timeout: timeoutMs }
      );
    }

    console.log("PASS: two browser peers reached WebRTC connected state and received remote audio tracks.");
  } finally {
    for (const context of contexts) await context.close();
    await browser.close();
  }
}

main().catch(error => {
  console.error("FAIL: WebRTC browser test", error);
  process.exitCode = 1;
});
