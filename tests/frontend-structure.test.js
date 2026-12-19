const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("client/index.html");
const modules = [
  "translations.js",
  "state.js",
  "core.js",
  "chat.js",
  "profile.js",
  "account.js",
  "realtime.js",
  "auth.js",
  "messaging.js",
  "calls.js",
  "auth-controls.js",
  "call-controls.js",
  "bootstrap.js"
];

test("frontend modules exist and are loaded in dependency order", () => {
  const loaded = [...html.matchAll(/<script src="\/js\/([^"]+)"><\/script>/g)].map((match) => match[1]);
  assert.deepEqual(loaded, modules);
  for (const file of modules) {
    assert.ok(fs.existsSync(path.join(root, "client", "js", file)), file + " should exist");
  }
  assert.ok(!fs.existsSync(path.join(root, "client", "app.js")), "the monolithic frontend entrypoint should be removed");
});

test("styles are separated by responsibility and loaded in order", () => {
  const entry = read("client/style.css").trim().split(/\r?\n/);
  assert.deepEqual(entry, [
    '@import url("./css/base.css");',
    '@import url("./css/chat.css");',
    '@import url("./css/auth.css");',
    '@import url("./css/polish.css");'
  ]);
  for (const file of ["base.css", "chat.css", "auth.css", "polish.css"]) {
    assert.ok(fs.existsSync(path.join(root, "client", "css", file)), file + " should exist");
  }
  assert.ok(fs.existsSync(path.join(root, "client", "file.jpg")), "the supplied login artwork should remain in the client assets");
  assert.ok(!read("client/css/base.css").includes("file.jpg"));
  const authCss = read("client/css/auth.css");
  assert.equal((authCss.match(/url\("\/file\.jpg"\)/g) || []).length, 2, "desktop and portrait login layouts should use the supplied artwork");
  assert.match(authCss, /aspect-ratio:\s*16\s*\/\s*9/);
  assert.match(authCss, /#forgotPasswordButton\s*\{[^}]*position:\s*absolute;[^}]*top:\s*75\.5%/s);
});

test("sign-in and account creation are distinct states", () => {
  assert.match(html, /id="loginButton" type="button"/);
  assert.match(html, /id="invitationField" hidden/);
  const auth = read("client/js/auth.js");
  assert.match(auth, /function setAuthMode\(mode\)/);
  assert.match(auth, /authenticate\(authMode\)/);
  assert.match(html, /class="password-field"/);
  assert.match(auth, /\$\("loginButton"\)\.addEventListener\("click", \(\) => \{\s*if \(authMode === "register"\) setAuthMode\("login"\);\s*else authenticate\("login"\);\s*\}\);/);
});

test("account recovery is separate from account creation and explains verification", () => {
  assert.match(html, /data-i18n="forgotPassword"/);
  assert.match(html, /id="accountChangeForm"/);
  const translations = read("client/js/translations.js");
  assert.match(translations, /forgotPassword:/);
  assert.match(translations, /recoveryHint:/);
});


test("peer cleanup closes the stored WebRTC connection", () => {
  const calls = read("client/js/calls.js");
  assert.match(calls, /const peer = peerConnections\.get\(userId\);\s*if \(peer\?\.pc\) peer\.pc\.close\(\);/);
});

test("the owner control panel remains a local website without a desktop-app build", () => {
  const workflow = read(".github/workflows/ci.yml");
  const launcher = read("launcher/launcher.js");
  assert.match(launcher, /http:\/\/\$\{HOST\}:\$\{PORT\}/);
  assert.match(launcher, /server\.listen\(PORT, HOST/);
  assert.match(launcher, /const HOST = "127\.0\.0\.1"/);
  assert.doesNotMatch(workflow, /windows-app|dotnet publish|upload-artifact/);
  assert.ok(fs.existsSync(path.join(root, "Dark-Spot-Control.bat")));
  assert.ok(!fs.existsSync(path.join(root, "launcher", "windows", "DarkSpotControl.csproj")));
});

test("Owner and Admin have a dedicated member-management panel", () => {
  assert.match(html, /id="adminUsersPanel"[^>]*hidden/);
  assert.match(html, /id="createMemberForm"/);
  assert.match(html, /id="adminUsers"/);
  const account = read("client/js/account.js");
  assert.match(account, /async function loadOwnerUsers\(\)/);
  assert.match(account, /\/api\/users\/"\s*\+\s*user\.id\s*\+\s*"\/suspension"/);
  const server = read("server/server.js");
  assert.match(server, /app\.post\("\/api\/users", requireAuth, requireAdmin/);
  assert.match(server, /app\.patch\("\/api\/users\/:id\/suspension", requireAuth, requireAdmin/);
  assert.match(server, /auth_version = auth_version \+ 1 WHERE id = \?/);
});
