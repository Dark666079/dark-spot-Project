const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { DATA_DIR, DB_PATH } = require("../config");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','admin','member')),
    auth_version INTEGER NOT NULL DEFAULT 0,
    suspended_at TEXT,
    avatar_preset TEXT NOT NULL DEFAULT 'shadow',
    avatar_file TEXT,
    totp_secret_enc TEXT,
    totp_pending_secret_enc TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_last_step INTEGER NOT NULL DEFAULT -1,
    totp_recovery_hashes TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions(expires_at);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    username TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    edited_at TEXT,
    media_file TEXT,
    media_name TEXT,
    media_mime TEXT,
    media_size INTEGER,
    client_message_id TEXT
  );
  CREATE TABLE IF NOT EXISTS account_change_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    change_type TEXT NOT NULL CHECK(change_type IN ('username','password')),
    proposed_username TEXT,
    proposed_password_hash TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_pending_account_change_per_user
    ON account_change_requests(user_id) WHERE status = 'pending';
  CREATE UNIQUE INDEX IF NOT EXISTS one_pending_username_change
    ON account_change_requests(proposed_username COLLATE NOCASE)
    WHERE status = 'pending' AND change_type = 'username' AND proposed_username IS NOT NULL;
  CREATE TABLE IF NOT EXISTS invitations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    used_by INTEGER REFERENCES users(id),
    revoked_at TEXT
  );
`);

const messageColumns = db.prepare("PRAGMA table_info(messages)").all();
if (!messageColumns.some((column) => column.name === "edited_at")) db.exec("ALTER TABLE messages ADD COLUMN edited_at TEXT");
if (!messageColumns.some((column) => column.name === "media_file")) db.exec("ALTER TABLE messages ADD COLUMN media_file TEXT");
if (!messageColumns.some((column) => column.name === "media_name")) db.exec("ALTER TABLE messages ADD COLUMN media_name TEXT");
if (!messageColumns.some((column) => column.name === "media_mime")) db.exec("ALTER TABLE messages ADD COLUMN media_mime TEXT");
if (!messageColumns.some((column) => column.name === "media_size")) db.exec("ALTER TABLE messages ADD COLUMN media_size INTEGER");
if (!messageColumns.some((column) => column.name === "client_message_id")) db.exec("ALTER TABLE messages ADD COLUMN client_message_id TEXT");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS unique_message_client_id ON messages(user_id, client_message_id) WHERE client_message_id IS NOT NULL");

const userColumns = db.prepare("PRAGMA table_info(users)").all();
if (!userColumns.some((column) => column.name === "auth_version")) {
  db.exec("ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0");
}
if (!userColumns.some((column) => column.name === "suspended_at")) {
  db.exec("ALTER TABLE users ADD COLUMN suspended_at TEXT");
}
if (!userColumns.some((column) => column.name === "avatar_preset")) db.exec("ALTER TABLE users ADD COLUMN avatar_preset TEXT NOT NULL DEFAULT 'shadow'");
if (!userColumns.some((column) => column.name === "avatar_file")) db.exec("ALTER TABLE users ADD COLUMN avatar_file TEXT");
if (!userColumns.some((column) => column.name === "totp_secret_enc")) db.exec("ALTER TABLE users ADD COLUMN totp_secret_enc TEXT");
if (!userColumns.some((column) => column.name === "totp_pending_secret_enc")) db.exec("ALTER TABLE users ADD COLUMN totp_pending_secret_enc TEXT");
if (!userColumns.some((column) => column.name === "totp_enabled")) db.exec("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0");
if (!userColumns.some((column) => column.name === "totp_last_step")) db.exec("ALTER TABLE users ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT -1");
if (!userColumns.some((column) => column.name === "totp_recovery_hashes")) db.exec("ALTER TABLE users ADD COLUMN totp_recovery_hashes TEXT NOT NULL DEFAULT '[]'");

// Disable any legacy authenticator enrollment now that website sign-in uses password only.
db.exec("UPDATE users SET totp_secret_enc = NULL, totp_pending_secret_enc = NULL, totp_enabled = 0, totp_last_step = -1, totp_recovery_hashes = '[]' WHERE totp_enabled <> 0 OR totp_secret_enc IS NOT NULL OR totp_pending_secret_enc IS NOT NULL");

module.exports = db;
