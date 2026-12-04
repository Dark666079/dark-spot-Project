const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { totpAt } = require("../server/two-factor");

async function getFreePort() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitFor(check, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw lastError || new Error("Timed out waiting for launcher/server state.");
}

test("local launcher starts, reports, and stops its server securely", async (t) => {
  const root = path.join(__dirname, "..");
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "dark-spot-launcher-test-"));
  const launcherPort = await getFreePort();
  const appPort = await getFreePort();
  const base = "http://127.0.0.1:" + launcherPort;
  const appBase = "http://127.0.0.1:" + appPort;
  const child = spawn(process.execPath, [path.join(root, "launcher", "launcher.js")], {
    cwd: root,
    env: {
      ...process.env,
      LAUNCHER_PORT: String(launcherPort),
      PORT: String(appPort),
      HOST: "127.0.0.1",
      DB_PATH: path.join(tempDir, "launcher-test.sqlite"),
      SESSION_SECRET: "launcher-test-session-secret-long-enough-123456",
      OWNER_SETUP_TOKEN: "launcher-test-owner-setup-token-long-enough-123456"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk.toString(); });
  child.stderr.on("data", (chunk) => { output += chunk.toString(); });

  t.after(async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await Promise.race([once(child, "exit"), new Promise((resolve) => setTimeout(resolve, 8000))]);
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const html = await waitFor(async () => {
    if (child.exitCode !== null) throw new Error("Launcher exited: " + output);
    const response = await fetch(base + "/").catch(() => null);
    if (!response || !response.ok) return null;
    return response.text();
  });
  assert.equal(html.includes("x-launcher-token"), false, "browser page must not receive the internal launcher token");
  assert.equal(html.includes("OWNER_SETUP_TOKEN"), false, "setup secret must never be embedded in the page");

  const initialStatus = await fetch(base + "/control/status");
  assert.equal(initialStatus.status, 401);
  const denied = await fetch(base + "/control/start", { method: "POST", headers: { Origin: base } });
  assert.equal(denied.status, 401);

  const badOrigin = await fetch(base + "/control/login", {
    method: "POST",
    headers: { Origin: "http://example.invalid", "content-type": "application/json" },
    body: JSON.stringify({ setupToken: "launcher-test-owner-setup-token-long-enough-123456" })
  });
  assert.equal(badOrigin.status, 403);

  const loginResponse = await fetch(base + "/control/login", {
    method: "POST",
    headers: { Origin: base, "content-type": "application/json" },
    body: JSON.stringify({ setupToken: "launcher-test-owner-setup-token-long-enough-123456" })
  });
  assert.equal(loginResponse.status, 200, output);
  const cookie = (loginResponse.headers.get("set-cookie") || "").split(";")[0];
  assert.match(cookie, /^darkspot_control=/);
  const headers = { Origin: base, Cookie: cookie, "content-type": "application/json" };

  const authenticatedStatus = await fetch(base + "/control/status", { headers });
  assert.equal(authenticatedStatus.status, 200);
  assert.equal((await authenticatedStatus.json()).running, false);

  const startResponse = await fetch(base + "/control/start", { method: "POST", headers, body: "{}" });
  assert.equal(startResponse.status, 200, output);
  assert.equal((await startResponse.json()).started, true);

  const appStatus = await waitFor(async () => {
    const response = await fetch(appBase + "/api/status").catch(() => null);
    if (!response || !response.ok) return null;
    return response.json();
  });
  assert.equal(appStatus.name, "Dark-Spot");

  const ownerSetup = await fetch(appBase + "/api/setup", {
    method: "POST",
    headers: { Origin: appBase, "content-type": "application/json" },
    body: JSON.stringify({
      setupToken: "launcher-test-owner-setup-token-long-enough-123456",
      username: "control_owner",
      password: "control_owner-password-123"
    })
  });
  assert.equal(ownerSetup.status, 201, output);

  const bootstrapOwnerLogin = await fetch(base + "/control/login", {
    method: "POST",
    headers: { Origin: base, "content-type": "application/json" },
    body: JSON.stringify({ username: "control_owner", password: "control_owner-password-123" })
  });
  assert.equal(bootstrapOwnerLogin.status, 200, "Owner must be able to enter the local controller to start the site and enroll 2FA");
  assert.equal((await bootstrapOwnerLogin.json()).twoFactorSetupRequired, true);

  const ownerCookieForSetup = (ownerSetup.headers.get("set-cookie") || "").split(";")[0];
  const twoFactorStart = await fetch(appBase + "/api/2fa/setup", {
    method: "POST",
    headers: { Origin: appBase, Cookie: ownerCookieForSetup, "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(twoFactorStart.status, 200, output);
  const twoFactorData = await twoFactorStart.json();
  const totpCode = totpAt(twoFactorData.secret, Math.floor(Date.now() / 30000));
  const twoFactorConfirm = await fetch(appBase + "/api/2fa/confirm", {
    method: "POST",
    headers: { Origin: appBase, Cookie: ownerCookieForSetup, "content-type": "application/json" },
    body: JSON.stringify({ code: totpCode })
  });
  assert.equal(twoFactorConfirm.status, 200, output);

  const runningStatus = await fetch(base + "/control/status", { headers });
  assert.equal((await runningStatus.json()).running, true);

  const heartbeat = await fetch(base + "/control/heartbeat", { method: "POST", headers, body: "{}" });
  assert.equal(heartbeat.status, 200);

  const stopResponse = await fetch(base + "/control/stop", { method: "POST", headers, body: "{}" });
  assert.equal(stopResponse.status, 200);
  assert.equal((await stopResponse.json()).stopped, true);

  await waitFor(async () => {
    const response = await fetch(base + "/control/status", { headers });
    return !(await response.json()).running;
  });

  const logout = await fetch(base + "/control/logout", { method: "POST", headers, body: "{}" });
  assert.equal(logout.status, 200);
  const afterLogout = await fetch(base + "/control/status", { headers });
  assert.equal(afterLogout.status, 401);

  const setupKeyRejected = await fetch(base + "/control/login", {
    method: "POST",
    headers: { Origin: base, "content-type": "application/json" },
    body: JSON.stringify({ setupToken: "launcher-test-owner-setup-token-long-enough-123456" })
  });
  assert.equal(setupKeyRejected.status, 401, "first-owner setup key must stop working after Owner creation");

  const missingOtp = await fetch(base + "/control/login", {
    method: "POST",
    headers: { Origin: base, "content-type": "application/json" },
    body: JSON.stringify({ username: "control_owner", password: "control_owner-password-123" })
  });
  assert.equal(missingOtp.status, 401, "Owner password alone must not unlock the local controller");

  const ownerLogin = await fetch(base + "/control/login", {
    method: "POST",
    headers: { Origin: base, "content-type": "application/json" },
    body: JSON.stringify({ username: "control_owner", password: "control_owner-password-123", code: totpAt(twoFactorData.secret, Math.floor(Date.now() / 30000) + 1) })
  });
  assert.equal(ownerLogin.status, 200, output);
  const ownerCookie = (ownerLogin.headers.get("set-cookie") || "").split(";")[0];
  const ownerHeaders = { Origin: base, Cookie: ownerCookie, "content-type": "application/json" };
  const ownerStatus = await fetch(base + "/control/status", { headers: ownerHeaders });
  assert.equal(ownerStatus.status, 200);

  const secondStart = await fetch(base + "/control/start", { method: "POST", headers: ownerHeaders, body: "{}" });
  assert.equal(secondStart.status, 200, output);
  const secondStop = await fetch(base + "/control/stop", { method: "POST", headers: ownerHeaders, body: "{}" });
  assert.equal(secondStop.status, 200);
  const ownerLogout = await fetch(base + "/control/logout", { method: "POST", headers: ownerHeaders, body: "{}" });
  assert.equal(ownerLogout.status, 200);
  await assert.rejects(() => fetch(appBase + "/api/status"));
});
