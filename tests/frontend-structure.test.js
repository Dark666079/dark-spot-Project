const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
const modules = [
  "translations.js",
  "state.js",
  "core.js",
  "chat.js",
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
