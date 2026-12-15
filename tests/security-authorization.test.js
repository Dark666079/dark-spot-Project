const test = require("node:test");
const assert = require("node:assert/strict");
const { requireAuth, requireOwner } = require("../server/middleware/auth");

function responseRecorder() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test("requireAuth refreshes the role from SQLite instead of trusting a stale session", () => {
  const req = {
    session: { user: { id: 7, username: "member", role: "owner", authVersion: 2 } },
    app: { locals: { db: { prepare: () => ({ get: () => ({ id: 7, username: "member", role: "member", authVersion: 2 }) }) } } } }
  };
  let continued = false;
  requireAuth(req, responseRecorder(), () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(req.currentUser.role, "member");
  assert.equal(req.session.user.role, "member");
});

test("requireOwner rejects a stale session after the account is no longer owner", () => {
  const req = {
    session: { user: { id: 7, role: "owner" } },
    currentUser: { id: 7, role: "owner" },
    app: { locals: { db: { prepare: () => ({ get: () => ({ role: "member" }) }) } } }
  };
  const res = responseRecorder();
  let continued = false;
  requireOwner(req, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "OWNER_ONLY");
});

test("requireAuth destroys sessions whose auth version has been revoked", () => {
  const req = {
    session: {
      user: { id: 7, role: "member", authVersion: 1 },
      destroy(callback) { this.destroyed = true; callback(); }
    },
    app: { locals: { db: { prepare: () => ({ get: () => ({ id: 7, username: "member", role: "member", authVersion: 2 }) }) } } }
  };
  const res = responseRecorder();
  let continued = false;
  requireAuth(req, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(req.session.destroyed, true);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "AUTH_REQUIRED");
});
