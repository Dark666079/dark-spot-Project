const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { totpAt, verifyTotp, createTotpSecret, encryptSecret, decryptSecret } = require("../server/two-factor");

async function getFreePort() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error("Server did not start: " + output)), 15000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/listening on http:\/\/localhost:(\d+)/);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error("Server exited: " + code + " " + output)); });
  });
}

test("TOTP utilities encrypt secrets and reject reused or invalid codes", () => {
  const secret = createTotpSecret();
  const now = 1_700_000_000_000;
  const step = Math.floor(now / 30000);
  const code = totpAt(secret, step);
  assert.equal(verifyTotp(secret, code, now, step - 1), step);
  assert.equal(verifyTotp(secret, code, now, step), null);
  assert.equal(verifyTotp(secret, "000000", now, step - 1) === step, false);
  const encrypted = encryptSecret(secret, "test-session-secret-long-enough");
  assert.notEqual(encrypted, secret);
  assert.equal(decryptSecret(encrypted, "test-session-secret-long-enough"), secret);
  assert.throws(() => decryptSecret(encrypted, "a-different-session-secret"));
});

test("mandatory 2FA enrollment, authenticator login and one-time recovery codes", async (t) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "dark-spot-2fa-"));
  const port = await getFreePort();
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server", "server.js")], {
    cwd: path.join(__dirname, ".."),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DB_PATH: path.join(tempDir, "two-factor.sqlite"),
      SESSION_SECRET: "test-only-two-factor-session-secret",
      OWNER_SETUP_TOKEN: "test-two-factor-owner-setup-token",
      REQUIRE_TWO_FACTOR: "true",
      NODE_ENV: "test"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  t.after(async () => {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", resolve);
      setTimeout(resolve, 2000);
    });
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const actualPort = await waitForServer(child);
  const base = "http://127.0.0.1:" + actualPort;
  const request = (url, options = {}) => fetch(base + url, options);
  const cookie = (response) => (response.headers.get("set-cookie") || "").split(";")[0];

  const setup = await request("/api/setup", {
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({ username:"secure_owner", password:"owner-password-123", setupToken:"test-two-factor-owner-setup-token" })
  });
  assert.equal(setup.status, 201);
  assert.equal((await setup.json()).requiresTwoFactorSetup, true);
  const ownerCookie = cookie(setup);

  const blocked = await request("/api/me", { headers:{cookie:ownerCookie} });
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).error, "TWO_FACTOR_SETUP_REQUIRED");

  const begin = await request("/api/2fa/setup", {
    method:"POST", headers:{cookie:ownerCookie,"content-type":"application/json"}, body:"{}"
  });
  assert.equal(begin.status, 200);
  const { secret, otpauthUri } = await begin.json();
  assert.match(otpauthUri, /^otpauth:\/\/totp\//);
  const step = Math.floor(Date.now() / 30000);
  const code = totpAt(secret, step);

  const confirm = await request("/api/2fa/confirm", {
    method:"POST", headers:{cookie:ownerCookie,"content-type":"application/json"},
    body:JSON.stringify({code})
  });
  assert.equal(confirm.status, 200);
  const { recoveryCodes } = await confirm.json();
  assert.equal(recoveryCodes.length, 10);

  const unlocked = await request("/api/me", {headers:{cookie:ownerCookie}});
  assert.equal(unlocked.status, 200);
  assert.equal((await unlocked.json()).user.username, "secure_owner");

  const logout = await request("/api/logout", {method:"POST",headers:{cookie:ownerCookie}});
  assert.equal(logout.status, 200);

  const login = await request("/api/login", {
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({username:"secure_owner",password:"owner-password-123"})
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).requiresTwoFactor, true);
  const pendingCookie = cookie(login);

  const verifyRecovery = await request("/api/login/verify", {
    method:"POST",headers:{cookie:pendingCookie,"content-type":"application/json"},
    body:JSON.stringify({code:recoveryCodes[0]})
  });
  assert.equal(verifyRecovery.status, 200);
  const recoveryLoginCookie = cookie(verifyRecovery);
  assert.equal((await request("/api/me",{headers:{cookie:recoveryLoginCookie}})).status,200);

  await request("/api/logout",{method:"POST",headers:{cookie:recoveryLoginCookie}});
  const secondLogin = await request("/api/login", {
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({username:"secure_owner",password:"owner-password-123"})
  });
  const secondPendingCookie = cookie(secondLogin);
  const reused = await request("/api/login/verify", {
    method:"POST",headers:{cookie:secondPendingCookie,"content-type":"application/json"},
    body:JSON.stringify({code:recoveryCodes[0]})
  });
  assert.equal(reused.status,401);
  assert.equal((await reused.json()).error,"TWO_FACTOR_CODE_INVALID");
});
