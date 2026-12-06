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

test("queues ICE candidates until the remote description is ready", async ({ page }) => {
  await page.addInitScript(() => {
    const events = [];
    class FakePeerConnection {
      constructor() {
        this.connectionState = "new";
        this.remoteDescription = null;
        window.__rtcEvents = events;
      }
      addTrack() {}
      async setRemoteDescription(description) {
        events.push("remote-description");
        this.remoteDescription = description;
      }
      async createAnswer() { return { type: "answer", sdp: "fake-answer" }; }
      async setLocalDescription(description) { this.localDescription = description; }
      async addIceCandidate(candidate) {
        events.push("ice-candidate");
        if (!this.remoteDescription) throw new Error("remote description is not set");
      }
      close() { this.connectionState = "closed"; }
    }
    window.RTCPeerConnection = FakePeerConnection;
    navigator.mediaDevices.getUserMedia = async () => ({
      getTracks: () => [{ stop() {}, enabled: true }],
      getAudioTracks: () => [{ stop() {}, enabled: true }]
    });
    class FakeWebSocket {
      static OPEN = 1;
      constructor() {
        this.readyState = 1;
        window.__fakeSocket = this;
        queueMicrotask(() => this.onopen && this.onopen());
      }
      send(raw) {
        const message = JSON.parse(raw);
        if (message.type === "join") {
          queueMicrotask(() => this.onmessage({ data: JSON.stringify({
            type: "joined",
            id: "z-local",
            members: [{ id: "a-peer", name: "Peer" }]
          }) }));
        }
      }
      close() { this.readyState = 3; }
      deliver(message) {
        this.onmessage({ data: JSON.stringify(message) });
      }
    }
    window.WebSocket = FakeWebSocket;
  });

  await page.goto("/voice.html");
  await page.getByLabel("نام نمایشی").fill("Tester");
  await page.getByRole("button", { name: "ورود به تماس" }).click();
  await expect.poll(() => page.evaluate(() => Boolean(window.__fakeSocket))).toBeTruthy();
  await expect(page.locator("#status")).toContainText("وصل شدی");

  await page.evaluate(() => {
    window.__fakeSocket.deliver({
      type: "signal",
      from: "a-peer",
      data: { kind: "ice", candidate: { candidate: "candidate:fake" } }
    });
    window.__fakeSocket.deliver({
      type: "signal",
      from: "a-peer",
      data: { kind: "offer", description: { type: "offer", sdp: "fake-offer" } }
    });
  });
  await expect.poll(() => page.evaluate(() => window.__rtcEvents.length)).toBe(2);
  const order = await page.evaluate(() => window.__rtcEvents);
  expect(order).toEqual(["remote-description", "ice-candidate"]);
});
