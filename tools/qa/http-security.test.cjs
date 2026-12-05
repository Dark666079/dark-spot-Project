"use strict";

const { spawn } = require("node:child_process");

const PORT = 32146;
const BASE = `http://127.0.0.1:${PORT}`;
let serverProcess;

describe("Dark-Spot HTTP surface checks", () => {
  beforeAll(async () => {
    serverProcess = spawn(process.execPath, ["server/server.js"], {
      cwd: process.cwd(),
      env: { ...process.env, HOST: "127.0.0.1", PORT: String(PORT) },
      stdio: "ignore"
    });
    const started = Date.now();
    while (Date.now() - started < 10000) {
      try {
        const response = await fetch(`${BASE}/health`);
        if (response.ok) return;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error("HTTP test server did not start");
  }, 15000);

  afterAll(() => {
    if (serverProcess && !serverProcess.killed) serverProcess.kill("SIGTERM");
  });

  it("serves the health endpoint with valid JSON", async () => {
    const response = await fetch(`${BASE}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, service: "dark-spot" });
  });

  it("serves the voice page with basic content security headers", async () => {
    const response = await fetch(`${BASE}/voice.html`);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain("تماس صوتی Dark-Spot");
  });

  it("does not expose unknown paths or accept unsupported methods", async () => {
    const missing = await fetch(`${BASE}/.env`);
    const unsupported = await fetch(`${BASE}/voice.html`, { method: "POST" });
    expect(missing.status).toBe(404);
    expect(unsupported.status).toBe(404);
  });
});
