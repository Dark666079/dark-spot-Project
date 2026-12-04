require("node:process").loadEnvFile(require("node:path").join(__dirname, "..", ".env"));

const crypto = require("node:crypto");
const http = require("node:http");
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const { createTotpSecret, verifyTotp, encryptSecret, decryptSecret, createRecoveryCodes, hashRecoveryCode, createOtpAuthUri } = require("./two-factor");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { Server } = require("socket.io");

const {
  PORT,
  HOST,
  MAX_USERS,
  MAX_CALL_PARTICIPANTS,
  SESSION_SECRET,
  OWNER_SETUP_TOKEN,
  CLIENT_DIR
} = require("./config");
const db = require("./db");
const { createInvitationRouter } = require("./modules/invitations");
const { requireAuth, requireAdmin, requireOwner } = require("./middleware/auth");
const { registerRealtime } = require("./realtime");
const { SQLiteSessionStore } = require("./session-store");

const app = express();
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
const server = http.createServer(app);
const io = new Server(server);
app.locals.db = db;
const sessionMiddleware = session({
  name: "darkspot.sid",
  store: new SQLiteSessionStore(db),
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
});

registerRealtime({ io, db, sessionMiddleware, maxCallParticipants: MAX_CALL_PARTICIPANTS });

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'", "ws:", "wss:"],
      fontSrc: ["'self'", "data:"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"]
    }
  }
}));
app.use(express.json({ limit: "20kb" }));
app.use(sessionMiddleware);
app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false
}));
app.use("/api", (req, res, next) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  const origin = req.get("origin");
  const fetchSite = req.get("sec-fetch-site");
  const expectedOrigin = req.protocol + "://" + req.get("host");
  if ((origin && origin !== expectedOrigin) || fetchSite === "cross-site") {
    return res.status(403).json({ error: "CROSS_SITE_REQUEST_BLOCKED" });
  }
  next();
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "LOGIN_RATE_LIMITED" }
});
const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "SETUP_RATE_LIMITED" }
});
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "REGISTRATION_RATE_LIMITED" }
});
const accountChangeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "ACCOUNT_CHANGE_RATE_LIMITED" }
});
const twoFactorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "TWO_FACTOR_RATE_LIMITED" }
});
const memberManagementLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "MEMBER_MANAGEMENT_RATE_LIMITED" }
});
app.use(express.static(CLIENT_DIR));
app.use("/api", createInvitationRouter({ db, requireAuth, requireOwner, maxUsers: MAX_USERS }));

const hashInvitation = (token) => crypto.createHash("sha256").update(token).digest("hex");
const nowIso = () => new Date().toISOString();

const publicUser = (user) => ({
  id: user.id,
  username: user.username,
  role: user.role
});

const sessionUser = (user) => ({ ...publicUser(user), authVersion: user.auth_version ?? 0 });

app.get("/api/2fa/status", requireAuth, (req, res) => {
  const user = db.prepare("SELECT totp_enabled FROM users WHERE id = ?").get(req.session.user.id);
  res.json({ enabled: Boolean(user?.totp_enabled), required: process.env.REQUIRE_TWO_FACTOR !== "false" });
});

app.post("/api/2fa/setup", requireAuth, twoFactorLimiter, (req, res) => {
  const user = db.prepare("SELECT username, totp_enabled FROM users WHERE id = ?").get(req.session.user.id);
  if (!user) return res.status(401).json({ error: "AUTH_REQUIRED" });
  if (user.totp_enabled) return res.status(409).json({ error: "TWO_FACTOR_ALREADY_ENABLED" });
  const secret = createTotpSecret();
  db.prepare("UPDATE users SET totp_pending_secret_enc = ? WHERE id = ?")
    .run(encryptSecret(secret, SESSION_SECRET), req.session.user.id);
  res.set("Cache-Control", "no-store");
  res.json({ secret, otpauthUri: createOtpAuthUri(secret, user.username) });
});

app.post("/api/2fa/confirm", requireAuth, twoFactorLimiter, (req, res) => {
  const user = db.prepare("SELECT totp_pending_secret_enc FROM users WHERE id = ?").get(req.session.user.id);
  if (!user?.totp_pending_secret_enc) return res.status(409).json({ error: "TWO_FACTOR_SETUP_NOT_STARTED" });
  let secret;
  try { secret = decryptSecret(user.totp_pending_secret_enc, SESSION_SECRET); }
  catch { return res.status(500).json({ error: "TWO_FACTOR_SECRET_ERROR" }); }
  const step = verifyTotp(secret, req.body.code);
  if (step === null) return res.status(400).json({ error: "TWO_FACTOR_CODE_INVALID" });
  const recoveryCodes = createRecoveryCodes();
  const recoveryHashes = recoveryCodes.map((code) => hashRecoveryCode(code, SESSION_SECRET));
  db.prepare("UPDATE users SET totp_secret_enc = totp_pending_secret_enc, totp_pending_secret_enc = NULL, totp_enabled = 1, totp_last_step = ?, totp_recovery_hashes = ? WHERE id = ?")
    .run(step, JSON.stringify(recoveryHashes), req.session.user.id);
  res.set("Cache-Control", "no-store");
  res.json({ ok: true, recoveryCodes });
});

app.post("/api/login/verify", twoFactorLimiter, (req, res) => {
  const pendingId = req.session.pendingTwoFactorUserId;
  if (!pendingId) return res.status(401).json({ error: "TWO_FACTOR_CHALLENGE_EXPIRED" });
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(pendingId);
  if (!user || user.suspended_at || !user.totp_enabled || !user.totp_secret_enc) {
    return req.session.destroy(() => res.status(401).json({ error: "TWO_FACTOR_CHALLENGE_EXPIRED" }));
  }
  let secret;
  try { secret = decryptSecret(user.totp_secret_enc, SESSION_SECRET); }
  catch { return res.status(500).json({ error: "TWO_FACTOR_SECRET_ERROR" }); }
  const supplied = String(req.body.code || "").trim();
  const acceptedStep = verifyTotp(secret, supplied, Date.now(), user.totp_last_step);
  let accepted = acceptedStep !== null;
  if (accepted) {
    db.prepare("UPDATE users SET totp_last_step = ? WHERE id = ?").run(acceptedStep, user.id);
  } else {
    let hashes = [];
    try { hashes = JSON.parse(user.totp_recovery_hashes || "[]"); } catch {}
    const candidate = hashRecoveryCode(supplied, SESSION_SECRET);
    const index = hashes.findIndex((hash) => {
      const a = Buffer.from(String(hash)); const b = Buffer.from(candidate);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
    if (index >= 0) {
      hashes.splice(index, 1);
      db.prepare("UPDATE users SET totp_recovery_hashes = ? WHERE id = ?").run(JSON.stringify(hashes), user.id);
      accepted = true;
    }
  }
  if (!accepted) return res.status(401).json({ error: "TWO_FACTOR_CODE_INVALID" });
  createSessionForUser(req, res, user, 200);
});

app.get("/api/status", (_req, res) => {
  const count = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
  res.json({
    name: "Dark-Spot",
    status: "running",
    maxUsers: MAX_USERS,
    maxCallParticipants: MAX_CALL_PARTICIPANTS,
    needsOwnerSetup: count === 0,
    ownerSetupAvailable: Boolean(OWNER_SETUP_TOKEN)
  });
});

function validateCredentials(username, password, res) {
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    res.status(400).json({ error: "USERNAME_RULES" });
    return false;
  }
  if (password.length < 8 || password.length > 72) {
    res.status(400).json({ error: "PASSWORD_RULES" });
    return false;
  }
  return true;
}

function createSessionForUser(req, res, user, statusCode = 201) {
  req.session.regenerate((sessionError) => {
    if (sessionError) return res.status(500).json({ error: "SESSION_ERROR" });
    req.session.user = sessionUser(user);
    req.session.save((saveError) => {
      if (saveError) return res.status(500).json({ error: "SESSION_ERROR" });
      res.status(statusCode).json({ user: publicUser(user), requiresTwoFactorSetup: !user.totp_enabled && process.env.REQUIRE_TWO_FACTOR !== "false" });
    });
  });
}

// The first owner is bootstrapped only with a local operator-provided secret.
app.post("/api/setup", setupLimiter, async (req, res) => {
  if (OWNER_SETUP_TOKEN.length < 32) return res.status(503).json({ error: "OWNER_SETUP_DISABLED" });
  const suppliedSetupToken = Buffer.from(String(req.body.setupToken || ""));
  const expectedSetupToken = Buffer.from(OWNER_SETUP_TOKEN);
  if (suppliedSetupToken.length !== expectedSetupToken.length || !crypto.timingSafeEqual(suppliedSetupToken, expectedSetupToken)) {
    return res.status(403).json({ error: "INVALID_SETUP_TOKEN" });
  }

  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!validateCredentials(username, password, res)) return;

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = db.transaction(() => {
      const count = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
      if (count !== 0) {
        const error = new Error("OWNER_ALREADY_EXISTS");
        error.code = "OWNER_ALREADY_EXISTS";
        throw error;
      }
      const result = db.prepare(
        "INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'owner')"
      ).run(username, passwordHash);
      return db.prepare("SELECT id, username, role, auth_version FROM users WHERE id = ?").get(result.lastInsertRowid);
    }).immediate();
    createSessionForUser(req, res, user);
  } catch (error) {
    if (error.code === "OWNER_ALREADY_EXISTS") return res.status(409).json({ error: "OWNER_ALREADY_EXISTS" });
    if (String(error.code).startsWith("SQLITE_CONSTRAINT")) return res.status(409).json({ error: "USERNAME_TAKEN" });
    console.error(error);
    res.status(500).json({ error: "SERVER_ERROR" });
  }
});

app.post("/api/register", registrationLimiter, async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const invitationCode = String(req.body.invitationCode || "").trim();
  if (!validateCredentials(username, password, res)) return;
  if (!/^[A-Za-z0-9_-]{32,100}$/.test(invitationCode)) {
    return res.status(403).json({ error: "INVITATION_INVALID" });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = db.transaction(() => {
      const count = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
      if (count >= MAX_USERS) {
        const error = new Error("USER_LIMIT");
        error.code = "USER_LIMIT";
        throw error;
      }
      const nameTaken = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(username);
      const nameReserved = db.prepare(
        "SELECT id FROM account_change_requests WHERE proposed_username = ? COLLATE NOCASE AND status = 'pending' AND change_type = 'username'"
      ).get(username);
      if (nameTaken || nameReserved) {
        const error = new Error("USERNAME_TAKEN");
        error.code = "USERNAME_TAKEN";
        throw error;
      }
      const now = nowIso();
      const invitation = db.prepare(
        "SELECT id FROM invitations WHERE token_hash = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?"
      ).get(hashInvitation(invitationCode), now);
      if (!invitation) {
        const error = new Error("INVITATION_INVALID");
        error.code = "INVITATION_INVALID";
        throw error;
      }
      const result = db.prepare(
        "INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'member')"
      ).run(username, passwordHash);
      const consumed = db.prepare(
        "UPDATE invitations SET used_at = ?, used_by = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL"
      ).run(now, result.lastInsertRowid, invitation.id);
      if (consumed.changes !== 1) {
        const error = new Error("INVITATION_INVALID");
        error.code = "INVITATION_INVALID";
        throw error;
      }
      return db.prepare("SELECT id, username, role FROM users WHERE id = ?").get(result.lastInsertRowid);
    }).immediate();

    createSessionForUser(req, res, user);
  } catch (error) {
    if (error.code === "USER_LIMIT") return res.status(403).json({ error: "USER_LIMIT" });
    if (error.code === "INVITATION_INVALID") return res.status(403).json({ error: "INVITATION_INVALID" });
    if (error.code === "USERNAME_TAKEN" || String(error.code).startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "USERNAME_TAKEN" });
    }
    console.error(error);
    res.status(500).json({ error: "SERVER_ERROR" });
  }
});

app.post("/api/login", loginLimiter, async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(username);

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "INVALID_CREDENTIALS" });
  }
  if (user.suspended_at) return res.status(403).json({ error: "ACCOUNT_SUSPENDED" });

  if (user.totp_enabled) {
    return req.session.regenerate((error) => {
      if (error) return res.status(500).json({ error: "SESSION_ERROR" });
      req.session.pendingTwoFactorUserId = user.id;
      req.session.save((saveError) => {
        if (saveError) return res.status(500).json({ error: "SESSION_ERROR" });
        res.json({ requiresTwoFactor: true });
      });
    });
  }
  createSessionForUser(req, res, user, 200);
});

app.post("/api/logout", requireAuth, (req, res) => {
  const user = db.prepare("SELECT role FROM users WHERE id = ?").get(req.session.user.id);
  const isOwner = user?.role === "owner";
  req.session.destroy(() => {
    res.json({ ok: true, hostShutdownScheduled: Boolean(isOwner && process.env.DARKSPOT_LAUNCHER_URL) });
    if (isOwner && process.env.DARKSPOT_LAUNCHER_URL && process.env.DARKSPOT_LAUNCHER_TOKEN) {
      setTimeout(() => {
        fetch(process.env.DARKSPOT_LAUNCHER_URL + "/internal/owner-logout", {
          method: "POST",
          headers: { "x-launcher-token": process.env.DARKSPOT_LAUNCHER_TOKEN }
        }).catch((error) => console.error("Could not notify local launcher:", error.message));
      }, 150);
    }
  });
});

app.get("/api/me", requireAuth, (req, res) => {
  const user = db.prepare("SELECT id, username, role, auth_version FROM users WHERE id = ?").get(req.session.user.id);
  if (!user) return res.status(401).json({ error: "AUTH_REQUIRED" });
  req.session.user = sessionUser(user);
  res.json({ user: publicUser(user) });
});


app.post("/api/account-change-requests", requireAuth, accountChangeLimiter, async (req, res) => {
  const type = req.body.type;
  const currentPassword = String(req.body.currentPassword || "");
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.session.user.id);
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) return res.status(401).json({ error: "CURRENT_PASSWORD_INVALID" });
  let proposedUsername = null, proposedPasswordHash = null;
  if (type === "username") {
    proposedUsername = String(req.body.newUsername || "").trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(proposedUsername)) return res.status(400).json({ error: "USERNAME_RULES" });
    if (proposedUsername.toLowerCase() === user.username.toLowerCase()) return res.status(400).json({ error: "SAME_USERNAME" });
  } else if (type === "password") {
    const newPassword = String(req.body.newPassword || "");
    if (newPassword.length < 8 || newPassword.length > 72) return res.status(400).json({ error: "PASSWORD_RULES" });
    proposedPasswordHash = await bcrypt.hash(newPassword, 12);
  } else return res.status(400).json({ error: "INVALID_CHANGE_TYPE" });
  let result;
  try {
    result = db.transaction(() => {
      if (type === "username") {
        const taken = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(proposedUsername);
        if (taken) {
          const error = new Error("USERNAME_TAKEN");
          error.code = "USERNAME_TAKEN";
          throw error;
        }
      }
      return db.prepare("INSERT INTO account_change_requests (user_id, change_type, proposed_username, proposed_password_hash) VALUES (?, ?, ?, ?)")
        .run(user.id, type, proposedUsername, proposedPasswordHash);
    }).immediate();
  } catch (error) {
    if (error.code === "USERNAME_TAKEN" || String(error.code).startsWith("SQLITE_CONSTRAINT")) {
      if (String(error.message).includes("proposed_username") || error.code === "USERNAME_TAKEN") return res.status(409).json({ error: "USERNAME_TAKEN" });
      return res.status(409).json({ error: "REQUEST_ALREADY_PENDING" });
    }
    throw error;
  }
  const request = { id:Number(result.lastInsertRowid), userId:user.id, username:user.username, type, proposedUsername };
  io.to("owner-room").emit("account-change:request", request);
  res.status(201).json({ ok:true, requestId:request.id, status:"pending" });
});

app.get("/api/account-change-requests", requireAuth, requireOwner, (_req, res) => {
  const requests = db.prepare(`SELECT r.id, r.user_id AS userId, u.username, r.change_type AS type, r.proposed_username AS proposedUsername, r.created_at AS createdAt FROM account_change_requests r JOIN users u ON u.id = r.user_id WHERE r.status = 'pending' ORDER BY r.id`).all();
  res.json({ requests });
});

app.patch("/api/account-change-requests/:id", requireAuth, requireOwner, (req, res) => {
  const decision = req.body.decision;
  if (!["approve","reject"].includes(decision)) return res.status(400).json({ error:"INVALID_DECISION" });
  let request;
  try {
    request = db.transaction(() => {
      const pending = db.prepare("SELECT * FROM account_change_requests WHERE id = ? AND status = 'pending'").get(Number(req.params.id));
      if (!pending) return null;
      if (decision === "approve") {
        if (pending.change_type === "username") {
          db.prepare("UPDATE users SET username = ? WHERE id = ?").run(pending.proposed_username, pending.user_id);
        } else {
          db.prepare("UPDATE users SET password_hash = ?, auth_version = auth_version + 1 WHERE id = ?").run(pending.proposed_password_hash, pending.user_id);
        }
      }
      const updated = db.prepare("UPDATE account_change_requests SET status = ?, proposed_password_hash = NULL WHERE id = ? AND status = 'pending'")
        .run(decision === "approve" ? "approved" : "rejected", pending.id);
      if (updated.changes !== 1) return null;
      return pending;
    })();
  } catch (error) {
    if (String(error.code).startsWith("SQLITE_CONSTRAINT")) return res.status(409).json({ error:"USERNAME_TAKEN" });
    throw error;
  }
  if (!request) return res.status(404).json({ error:"REQUEST_NOT_FOUND" });
  if (decision === "approve" && request.change_type === "password") {
    io.in("user-" + request.user_id).disconnectSockets(true);
  }
  io.to("user-" + request.user_id).emit("account-change:result", { requestId:request.id, decision, type:request.change_type });
  res.json({ ok:true });
});

app.get("/api/messages", requireAuth, (_req, res) => {
  const messages = db.prepare(
    "SELECT id, user_id AS userId, username, body, created_at AS createdAt, edited_at AS editedAt FROM messages ORDER BY id DESC LIMIT 100"
  ).all().reverse();
  res.json({ messages });
});

app.patch("/api/messages/:id", requireAuth, (req, res) => {
  const body = String(req.body.body || "").trim();
  if (!body || body.length > 2000) return res.status(400).json({ error: "MESSAGE_RULES" });
  const messageId = Number(req.params.id);
  if (!Number.isSafeInteger(messageId) || messageId < 1) return res.status(400).json({ error: "MESSAGE_NOT_FOUND" });
  const result = db.prepare(
    "UPDATE messages SET body = ?, edited_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?"
  ).run(body, messageId, req.session.user.id);
  if (!result.changes) return res.status(404).json({ error: "MESSAGE_NOT_FOUND_OR_FORBIDDEN" });
  const message = db.prepare(
    "SELECT id, user_id AS userId, username, body, created_at AS createdAt, edited_at AS editedAt FROM messages WHERE id = ?"
  ).get(messageId);
  io.to("main-room").emit("chat:updated", message);
  res.json({ message });
});

app.delete("/api/messages/:id", requireAuth, (req, res) => {
  const actor = db.prepare("SELECT role FROM users WHERE id = ?").get(req.session.user.id);
  if (!actor || !["owner", "admin"].includes(actor.role)) return res.status(403).json({ error: "ADMIN_REQUIRED" });
  const messageId = Number(req.params.id);
  if (!Number.isSafeInteger(messageId) || messageId < 1) return res.status(400).json({ error: "MESSAGE_NOT_FOUND" });
  const result = db.prepare("DELETE FROM messages WHERE id = ?").run(messageId);
  if (!result.changes) return res.status(404).json({ error: "MESSAGE_NOT_FOUND" });
  io.to("main-room").emit("chat:deleted", { id: messageId });
  res.json({ ok: true, id: messageId });
});

app.get("/api/users", requireAuth, requireAdmin, (req, res) => {
  const users = req.session.user.role === "owner"
    ? db.prepare("SELECT id, username, role, created_at AS createdAt, suspended_at AS suspendedAt FROM users ORDER BY id").all()
    : db.prepare("SELECT id, username, role, created_at AS createdAt, suspended_at AS suspendedAt FROM users WHERE role = 'member' ORDER BY id").all();
  res.json({ users });
});

app.post("/api/users", requireAuth, requireAdmin, memberManagementLimiter, async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!validateCredentials(username, password, res)) return;
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = db.transaction(() => {
      const count = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
      if (count >= MAX_USERS) {
        const error = new Error("USER_LIMIT");
        error.code = "USER_LIMIT";
        throw error;
      }
      const reserved = db.prepare(
        "SELECT id FROM account_change_requests WHERE proposed_username = ? COLLATE NOCASE AND status = 'pending' AND change_type = 'username'"
      ).get(username);
      if (reserved) {
        const error = new Error("USERNAME_TAKEN");
        error.code = "USERNAME_TAKEN";
        throw error;
      }
      const result = db.prepare(
        "INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'member')"
      ).run(username, passwordHash);
      return db.prepare("SELECT id, username, role FROM users WHERE id = ?").get(result.lastInsertRowid);
    }).immediate();
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (error.code === "USER_LIMIT") return res.status(403).json({ error: "USER_LIMIT" });
    if (error.code === "USERNAME_TAKEN" || String(error.code).startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "USERNAME_TAKEN" });
    }
    console.error(error);
    res.status(500).json({ error: "SERVER_ERROR" });
  }
});

app.patch("/api/users/:id/suspension", requireAuth, requireAdmin, memberManagementLimiter, (req, res) => {
  if (typeof req.body.suspended !== "boolean") return res.status(400).json({ error: "INVALID_SUSPENSION_STATE" });
  const targetUserId = Number(req.params.id);
  if (!Number.isSafeInteger(targetUserId) || targetUserId < 1) return res.status(400).json({ error: "USER_NOT_FOUND" });
  const actor = req.session.user;
  if (targetUserId === actor.id) return res.status(403).json({ error: "CANNOT_SUSPEND_SELF" });
  const target = db.prepare("SELECT id, role FROM users WHERE id = ?").get(targetUserId);
  if (!target || target.role === "owner" || (actor.role === "admin" && target.role !== "member")) {
    return res.status(target ? 403 : 404).json({ error: target ? "CANNOT_SUSPEND_ROLE" : "USER_NOT_FOUND" });
  }
  const suspendedAt = req.body.suspended ? nowIso() : null;
  const result = db.prepare(
    "UPDATE users SET suspended_at = ?, auth_version = auth_version + 1 WHERE id = ?"
  ).run(suspendedAt, targetUserId);
  if (!result.changes) return res.status(404).json({ error: "USER_NOT_FOUND" });
  io.in("user-" + targetUserId).disconnectSockets(true);
  res.json({ ok: true, suspended: req.body.suspended });
});

app.patch("/api/users/:id/role", requireAuth, requireOwner, (req, res) => {
  const role = req.body.role;
  if (!["admin", "member"].includes(role)) {
    return res.status(400).json({ error: "INVALID_ROLE" });
  }
  const targetUserId = Number(req.params.id);
  if (!Number.isSafeInteger(targetUserId) || targetUserId < 1) {
    return res.status(400).json({ error: "USER_NOT_FOUND" });
  }
  const result = db.prepare("UPDATE users SET role = ?, auth_version = auth_version + 1 WHERE id = ? AND role != 'owner'")
    .run(role, targetUserId);
  if (!result.changes) return res.status(404).json({ error: "USER_NOT_FOUND" });
  io.in("user-" + targetUserId).disconnectSockets(true);
  res.json({ ok: true });
});

server.listen(PORT, HOST, () => {
  const address = server.address();
  const actualPort = address && typeof address === "object" ? address.port : PORT;
  console.log(`Dark-Spot server listening on http://localhost:${actualPort}`);
  console.log(`Account limit: ${MAX_USERS}; call participant limit: ${MAX_CALL_PARTICIPANTS}`);
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  io.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
