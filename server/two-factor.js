const crypto = require("node:crypto");

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;

function base32Encode(buffer) {
  let bits = 0, value = 0, output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(text) {
  let bits = 0, value = 0;
  const output = [];
  for (const char of String(text).toUpperCase().replace(/=+$/g, "").replace(/\s/g, "")) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("INVALID_BASE32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function createTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function totpAt(secret, step) {
  const key = base32Decode(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto.createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, "0");
}

function verifyTotp(secret, suppliedCode, now = Date.now(), lastAcceptedStep = -1) {
  const code = String(suppliedCode || "").replace(/\s|-/g, "");
  if (!/^\d{6}$/.test(code)) return null;
  const currentStep = Math.floor(now / 1000 / STEP_SECONDS);
  for (const step of [currentStep, currentStep - 1, currentStep + 1]) {
    if (step <= lastAcceptedStep) continue;
    const expected = Buffer.from(totpAt(secret, step));
    const actual = Buffer.from(code);
    if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) return step;
  }
  return null;
}

function encryptionKey(sessionSecret) {
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(sessionSecret), Buffer.from("darkspot-2fa"), Buffer.from("totp-secret-encryption"), 32));
}

function encryptSecret(secret, sessionSecret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(sessionSecret), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

function decryptSecret(payload, sessionSecret) {
  const [ivText, tagText, encryptedText] = String(payload || "").split(".");
  if (!ivText || !tagText || !encryptedText) throw new Error("INVALID_ENCRYPTED_SECRET");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(sessionSecret), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encryptedText, "base64url")), decipher.final()]).toString("utf8");
}

function hashRecoveryCode(code, sessionSecret) {
  return crypto.createHmac("sha256", encryptionKey(sessionSecret)).update(String(code).replace(/-/g, "").toUpperCase()).digest("hex");
}

function createRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(6).toString("hex").toUpperCase();
    return raw.match(/.{1,4}/g).join("-");
  });
}

function createOtpAuthUri(secret, username, issuer = "Dark-Spot") {
  const label = encodeURIComponent(issuer + ":" + username);
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: "6", period: String(STEP_SECONDS) });
  return "otpauth://totp/" + label + "?" + params.toString();
}

module.exports = {
  createTotpSecret, verifyTotp, encryptSecret, decryptSecret,
  createRecoveryCodes, hashRecoveryCode, createOtpAuthUri, totpAt
};
