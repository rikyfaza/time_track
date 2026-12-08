const bcrypt = require('bcryptjs');
const db = require('../lib/db');
const { httpError } = require('../lib/http');
const { asInt, normalizeUserPayload } = require('../lib/validate');

const BCRYPT_COST = 10;

async function list(req, res) {
  const users = await db.listUsers();
  res.json({ users });
}

async function create(req, res) {
  const payload = normalizeUserPayload(req.body, { isCreate: true });
  const passwordHash = await bcrypt.hash(payload.password, BCRYPT_COST);
  const user = await db.createUserWithExecutor({
    name: payload.name,
    passwordHash,
    role: payload.role,
    isActive: payload.isActive,
    sortOrder: payload.sortOrder,
  });
  res.status(201).json({ user });
}

async function update(req, res) {
  const id = asInt(req.params.id, 'User ID', 1, 2147483647);
  const payload = normalizeUserPayload(req.body, { isCreate: false });

  if (id === req.user.id && !payload.isActive) {
    throw httpError(400, 'Tidak dapat menonaktifkan akun yang sedang login');
  }
  if (id === req.user.id && payload.role !== 'admin') {
    throw httpError(400, 'Tidak dapat menurunkan role akun yang sedang login');
  }

  const passwordHash = payload.password ? await bcrypt.hash(payload.password, BCRYPT_COST) : null;
  const user = await db.updateUserWithExecutor(id, {
    name: payload.name,
    passwordHash,
    role: payload.role,
    isActive: payload.isActive,
    sortOrder: payload.sortOrder,
  });
  res.json({ user });
}

async function remove(req, res) {
  const id = asInt(req.params.id, 'User ID', 1, 2147483647);
  if (id === req.user.id) {
    throw httpError(400, 'Tidak dapat menghapus akun yang sedang login');
  }
  await db.deleteUserWithExecutor(id);
  res.json({ ok: true });
}

module.exports = { list, create, update, remove };
