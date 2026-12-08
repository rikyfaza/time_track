const db = require('../lib/db');
const { SESSION_COOKIE_NAME, parseCookies, verifySessionToken, clearSessionCookie } = require('../lib/auth');

async function resolveRequestUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  const parsed = verifySessionToken(token);
  if (!parsed) return null;

  const user = await db.findUserById(parsed.uid);
  if (!user || !user.isActive) return null;
  return user;
}

async function requireAuth(req, res, next) {
  try {
    const user = await resolveRequestUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login terlebih dahulu' });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

async function requireAuthPage(req, res, next) {
  try {
    const user = await resolveRequestUser(req);
    if (!user) {
      clearSessionCookie(req, res);
      return res.redirect('/login');
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Silakan login terlebih dahulu' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki izin untuk fitur ini' });
    }
    next();
  };
}

module.exports = {
  resolveRequestUser,
  requireAuth,
  requireAuthPage,
  requireRole,
};
