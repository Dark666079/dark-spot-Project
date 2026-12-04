const { createCallSignaling } = require("../modules/calls");

function registerRealtime({ io, db, sessionMiddleware, maxCallParticipants = 6 }) {
  const calls = createCallSignaling({ io, db, maxParticipants: maxCallParticipants });
  io.engine.use(sessionMiddleware);

  io.use((socket, next) => {
    const sessionUser = socket.request.session?.user;
    if (!sessionUser) return next(new Error("AUTH_REQUIRED"));
    const user = db.prepare("SELECT auth_version, suspended_at FROM users WHERE id = ?").get(sessionUser.id);
    if (!user || user.auth_version !== sessionUser.authVersion || user.suspended_at) return next(new Error("AUTH_REQUIRED"));
    next();
  });

  io.on("connection", (socket) => {
    const user = socket.request.session.user;
    socket.join("main-room");
    if (user.role === "owner") socket.join("owner-room");
    socket.join("user-" + user.id);
    calls.attach(socket);
    socket.emit("members:media-snapshot", { participants: calls.snapshot() });
    io.to("main-room").emit("members:presence");

    let windowStartedAt = Date.now();
    let messageCount = 0;
    socket.on("chat:send", (payload, acknowledge) => {
      const ack = typeof acknowledge === "function" ? acknowledge : () => {};
      const now = Date.now();
      if (now - windowStartedAt >= 10000) {
        windowStartedAt = now;
        messageCount = 0;
      }
      messageCount += 1;
      if (messageCount > 8) {
        const retryAfterMs = Math.max(0, 10000 - (now - windowStartedAt));
        socket.emit("chat:error", { error: "RATE_LIMITED", retryAfterMs });
        ack({ ok: false, error: "RATE_LIMITED", retryAfterMs });
        return;
      }

      const body = String(typeof payload === "string" ? payload : payload?.body || "").trim();
      const clientMessageId = typeof payload === "object" && payload
        ? String(payload.clientMessageId || "").trim() || null
        : null;
      if (clientMessageId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientMessageId)) {
        ack({ ok: false, error: "INVALID_CLIENT_MESSAGE_ID" });
        return;
      }
      if (!body || body.length > 2000) {
        ack({ ok: false, error: "MESSAGE_RULES" });
        return;
      }

      const currentUser = db.prepare("SELECT username, auth_version, suspended_at FROM users WHERE id = ?").get(user.id);
      if (!currentUser || currentUser.auth_version !== user.authVersion || currentUser.suspended_at) {
        socket.disconnect(true);
        ack({ ok: false, error: "AUTH_REQUIRED" });
        return;
      }

      if (clientMessageId) {
        const existing = db.prepare(
          "SELECT id, user_id AS userId, username, body, created_at AS createdAt, edited_at AS editedAt, media_file AS mediaFile, media_name AS mediaName, media_mime AS mediaMime, media_size AS mediaSize FROM messages WHERE user_id = ? AND client_message_id = ?"
        ).get(user.id, clientMessageId);
        if (existing) {
          ack({ ok: true, duplicate: true, message: existing });
          return;
        }
      }

      const result = db.prepare(
        "INSERT INTO messages (user_id, username, body, client_message_id) VALUES (?, ?, ?, ?)"
      ).run(user.id, currentUser.username, body, clientMessageId);
      const message = db.prepare(
        "SELECT id, user_id AS userId, username, body, created_at AS createdAt, edited_at AS editedAt, media_file AS mediaFile, media_name AS mediaName, media_mime AS mediaMime, media_size AS mediaSize FROM messages WHERE id = ?"
      ).get(result.lastInsertRowid);
      io.to("main-room").emit("chat:message", message);
      ack({ ok: true, duplicate: false, message });
    });
    socket.on("disconnect", () => io.to("main-room").emit("members:presence"));
  });
}

module.exports = { registerRealtime };
