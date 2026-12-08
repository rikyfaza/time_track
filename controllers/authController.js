const bcrypt = require('bcryptjs');
const db = require('../lib/db');
const { httpError } = require('../lib/http');
const { asText, normalizeProfilePayload } = require('../lib/validate');
const {
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginAttempts,
} = require('../lib/auth');

const BCRYPT_COST = 10;

async function login(req, res) {
  const rate = checkLoginRateLimit(req);
  if (!rate.allowed) {
    res.set('Retry-After', String(rate.retryAfterSec));
    throw httpError(429, 'Terlalu banyak percobaan login. Silakan coba lagi beberapa menit lagi.');
  }

  const username = asText(req.body?.username, 'Username', { max: 100 });
  const password = String(req.body?.password ?? '');
  if (!password) {
    throw httpError(400, 'Password wajib diisi');
  }

  const user = await db.findUserForLogin(username);
  const passwordValid = user ? await bcrypt.compare(password, user.passwordHash) : false;

  if (!user || !user.isActive || !passwordValid) {
    recordFailedLogin(rate.ip);
    throw httpError(401, 'Username atau password salah');
  }

  clearLoginAttempts(rate.ip);

  const token = signSessionToken(user.id);
  setSessionCookie(req, res, token);

  const { passwordHash, ...safeUser } = user;
  res.json({ user: safeUser });
}

async function logout(req, res) {
  clearSessionCookie(req, res);
  res.json({ ok: true });
}

async function me(req, res) {
  res.json({ user: req.user });
}

async function updateProfile(req, res) {
  const payload = normalizeProfilePayload(req.body);
  const passwordHash = payload.password ? await bcrypt.hash(payload.password, BCRYPT_COST) : null;
  const user = await db.updateOwnProfile(req.user.id, {
    name: payload.name,
    passwordHash,
  });
  res.json({ user });
}

module.exports = { login, logout, me, updateProfile };
