const db = require('../lib/db');
const { normalizeExecutor, asInt } = require('../lib/validate');

async function list(req, res) {
  const includeInactive = req.query.all === '1' || req.query.all === 'true';
  const executors = await db.listExecutors({ includeInactive });
  res.json({ executors });
}

async function create(req, res) {
  const executor = normalizeExecutor(req.body);
  const saved = await db.createExecutor(executor);
  res.status(201).json({ executor: saved });
}

async function update(req, res) {
  const id = asInt(req.params.id, 'Executor ID', 1, 2147483647);
  const executor = normalizeExecutor(req.body);
  const saved = await db.updateExecutor(id, executor);
  res.json({ executor: saved });
}

async function remove(req, res) {
  const id = asInt(req.params.id, 'Executor ID', 1, 2147483647);
  await db.deleteExecutor(id);
  res.json({ ok: true });
}

module.exports = { list, create, update, remove };
