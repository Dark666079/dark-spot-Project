function requireAuth(req, res, next) {
  const sessionUser = req.session.user;
  if (!sessionUser) return res.status(401).json({ error: "AUTH_REQUIRED" });

  const user = req.app.locals.db.prepare(
    "SELECT id, username, role, auth_version AS authVersion FROM users WHERE id = ?"
  ).get(sessionUser.id);

  if (!user || user.authVersion !== sessionUser.authVersion) {
    return req.session.destroy(() => res.status(401).json({ error: "AUTH_REQUIRED" }));
  }

  // Roles are authoritative in SQLite, never in a potentially stale session.
  req.session.user = {
    id: user.id,
    username: user.username,
    role: user.role,
    authVersion: user.authVersion
  };
  req.currentUser = req.session.user;
  next();
}

function requireOwner(req, res, next) {
  const userId = req.currentUser?.id || req.session.user?.id;
  if (!userId) return res.status(401).json({ error: "AUTH_REQUIRED" });

  const user = req.app.locals.db.prepare("SELECT role FROM users WHERE id = ?").get(userId);
  if (!user || user.role !== "owner") {
    return res.status(403).json({ error: "OWNER_ONLY" });
  }
  next();
}

module.exports = { requireAuth, requireOwner };
