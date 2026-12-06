const { test, expect } = require("@playwright/test");

test("server health endpoint responds", async ({ request }) => {
  const response = await request.get("/health");
  expect(response.ok()).toBeTruthy();
  await expect(response.json()).resolves.toMatchObject({ ok: true, service: "dark-spot", voice: true });
});

test("dashboard loads with its main navigation and chat controls", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Dark-Spot/);
  await expect(page.getByRole("heading", { name: "فضای گفتگو" })).toBeVisible();
  for (const name of ["خانه", "پیام‌ها", "صوت و تصویر", "اعضا", "تنظیمات", "درباره"]) {
    await expect(page.getByRole("button", { name: new RegExp(name) }).first()).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "ارسال پیام" })).toBeVisible();
  await expect(page.getByRole("button", { name: "تماس صوتی" })).toBeVisible();
});

test("dashboard navigation and settings buttons respond", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-view="settings"]').click();
  await expect(page.getByRole("heading", { name: "تنظیمات" })).toBeVisible();
  await page.getByRole("button", { name: "فعال / غیرفعال" }).click();
  await expect(page.getByRole("status")).toContainText("اعلان‌ها غیرفعال شدند");
  await page.locator('[data-view="about"]').click();
  await expect(page.getByRole("heading", { name: "درباره Dark Spot" })).toBeVisible();
  await page.locator('[data-view="home"]').click();
  await expect(page.getByRole("heading", { name: "فضای گفتگو" })).toBeVisible();
});

test("chat controls add messages and filter conversations", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("متن پیام").fill("آزمایش دکمه ارسال");
  await page.getByRole("button", { name: "ارسال پیام" }).click();
  await expect(page.locator("#messages")).toContainText("آزمایش دکمه ارسال");
  await page.getByLabel("جستجو در گفتگوها").fill("Nova");
  await expect(page.locator('[data-chat="Nova"]')).toBeVisible();
  await expect(page.locator('[data-chat="Shadow"]')).toBeHidden();
  await page.getByLabel("افزودن ایموجی").click();
  await expect(page.getByLabel("متن پیام")).toHaveValue(/😊/);
});

test("chat clear and message edit controls work", async ({ page }) => {
  await page.goto("/");
  page.once("dialog", dialog => dialog.accept("متن ویرایش‌شده"));
  await page.getByRole("button", { name: "ویرایش پیام" }).first().click();
  await expect(page.locator("#messages")).toContainText("متن ویرایش‌شده");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "پاک کردن چت" }).click();
  await expect(page.locator("#messages .message")).toHaveCount(0);
});

test("voice page remains available separately", async ({ page }) => {
  await page.goto("/voice.html");
  await expect(page).toHaveTitle(/تماس صوتی/);
  await expect(page.getByRole("heading", { name: "تماس صوتی Dark-Spot" })).toBeVisible();
  await expect(page.getByLabel("نام نمایشی")).toBeVisible();
  await expect(page.getByLabel("کد اتاق")).toBeVisible();
  await expect(page.getByRole("button", { name: "ورود به تماس" })).toBeEnabled();
});

test("dashboard fits a narrow mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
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
      constructor() { this.connectionState = "new"; this.remoteDescription = null; window.__rtcEvents = events; }
      addTrack() {}
      async setRemoteDescription(description) { events.push("remote-description"); this.remoteDescription = description; }
      async createAnswer() { return { type: "answer", sdp: "fake-answer" }; }
      async setLocalDescription(description) { this.localDescription = description; }
      async addIceCandidate() { events.push("ice-candidate"); if (!this.remoteDescription) throw new Error("remote description is not set"); }
      close() { this.connectionState = "closed"; }
    }
    window.RTCPeerConnection = FakePeerConnection;
    navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() {}, enabled: true }], getAudioTracks: () => [{ stop() {}, enabled: true }] });
    class FakeWebSocket {
      static OPEN = 1;
      constructor() { this.readyState = 1; window.__fakeSocket = this; queueMicrotask(() => this.onopen && this.onopen()); }
      send(raw) {
        const message = JSON.parse(raw);
        if (message.type === "join") queueMicrotask(() => this.onmessage({ data: JSON.stringify({ type: "joined", id: "z-local", members: [{ id: "a-peer", name: "Peer" }] }) }));
      }
      close() { this.readyState = 3; }
      deliver(message) { this.onmessage({ data: JSON.stringify(message) }); }
    }
    window.WebSocket = FakeWebSocket;
  });
  await page.goto("/voice.html");
  await page.getByLabel("نام نمایشی").fill("Tester");
  await page.getByRole("button", { name: "ورود به تماس" }).click();
  await expect.poll(() => page.evaluate(() => Boolean(window.__fakeSocket))).toBeTruthy();
  await expect(page.locator("#status")).toContainText("وصل شدی");
  await page.evaluate(() => {
    window.__fakeSocket.deliver({ type: "signal", from: "a-peer", data: { kind: "ice", candidate: { candidate: "candidate:fake" } } });
    window.__fakeSocket.deliver({ type: "signal", from: "a-peer", data: { kind: "offer", description: { type: "offer", sdp: "fake-offer" } } });
  });
  await expect.poll(() => page.evaluate(() => window.__rtcEvents.length)).toBe(2);
  expect(await page.evaluate(() => window.__rtcEvents)).toEqual(["remote-description", "ice-candidate"]);
});

test("dashboard responsive layout fits phone, tablet, laptop and desktop widths", async ({ page }) => {
  const viewports = [
    { width: 320, height: 740, label: "small phone" },
    { width: 390, height: 844, label: "phone" },
    { width: 768, height: 1024, label: "tablet portrait" },
    { width: 1024, height: 768, label: "tablet landscape" },
    { width: 1366, height: 768, label: "laptop" },
    { width: 1920, height: 1080, label: "desktop" }
  ];

  await page.goto("/");
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expect(page.getByRole("heading", { name: "فضای گفتگو" })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth
    }));
    expect(dimensions.content, `horizontal overflow at ${viewport.label} (${viewport.width}px)`)
      .toBeLessThanOrEqual(dimensions.viewport);
    await expect(page.getByRole("button", { name: "ارسال پیام" })).toBeVisible();
  }
});


test("dashboard utility buttons respond and unfinished actions are identified", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "اعلان‌ها" }).click();
  await expect(page.getByRole("status")).toContainText("اعلان تازه‌ای وجود ندارد");

  await page.getByRole("button", { name: "پروفایل" }).click();
  await expect(page.getByRole("status")).toContainText("Dark Traveler");

  await page.getByRole("button", { name: "گزینه‌های گفتگو" }).click();
  await expect(page.getByRole("status")).toContainText("در نسخه بعدی فعال می‌شود");

  await page.getByRole("button", { name: "تماس تصویری" }).click();
  await expect(page.getByRole("status")).toContainText("هنوز پیاده‌سازی نشده");

  page.once("dialog", dialog => dialog.accept("گفتگوی آزمایشی"));
  await page.getByRole("button", { name: /گفتگوی جدید/ }).click();
  await expect(page.locator('[data-chat="گفتگوی آزمایشی"]')).toBeVisible();
  await expect(page.locator("#chatName")).toHaveText("گفتگوی آزمایشی");

  await page.locator("#fileInput").setInputFiles({
    name: "sample.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("sample")
  });
  await expect(page.locator("#messages")).toContainText("sample.txt");

  await page.getByRole("button", { name: "صوت و تصویر" }).click();
  await expect(page.getByRole("heading", { name: "صوت و تصویر" })).toBeVisible();
  await page.getByRole("button", { name: /ورود به صفحه تماس/ }).click();
  await expect(page).toHaveURL(/\/voice\.html$/);
});

test("voice call mute and leave controls update state", async ({ page }) => {
  await page.addInitScript(() => {
    const audioTrack = { enabled: true, stop() {} };
    const stream = { getTracks: () => [audioTrack], getAudioTracks: () => [audioTrack] };
    navigator.mediaDevices.getUserMedia = async () => stream;
    class FakeWebSocket {
      static OPEN = 1;
      constructor() {
        this.readyState = 1;
        window.__testSocket = this;
        queueMicrotask(() => this.onopen && this.onopen());
      }
      send(raw) {
        const data = JSON.parse(raw);
        if (data.type === "join") queueMicrotask(() => this.onmessage({
          data: JSON.stringify({ type: "joined", id: "local", members: [] })
        }));
      }
      close() { this.readyState = 3; }
    }
    window.WebSocket = FakeWebSocket;
    window.__testAudioTrack = audioTrack;
  });

  await page.goto("/voice.html");
  await page.getByLabel("نام نمایشی").fill("Button Tester");
  await page.getByRole("button", { name: "ورود به تماس" }).click();
  await expect(page.locator("#status")).toContainText("وصل شدی");

  await page.getByRole("button", { name: "خاموش کردن میکروفن" }).click();
  expect(await page.evaluate(() => window.__testAudioTrack.enabled)).toBe(false);
  await expect(page.getByRole("button", { name: "روشن کردن میکروفن" })).toBeVisible();

  await page.getByRole("button", { name: "خروج از تماس" }).click();
  await expect(page.locator("#status")).toContainText("از تماس خارج شدی");
  await expect(page.getByRole("button", { name: "ورود به تماس" })).toBeEnabled();
});
