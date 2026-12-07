const db = require('../lib/db');
const { STATUSES, normalizeTask, asText, asInt, asEnum } = require('../lib/validate');

async function create(req, res) {
  const task = normalizeTask(req.body);
  if (req.body?.projectId || req.query?.projectId) {
    task.projectId = asText(req.body?.projectId || req.query?.projectId, 'Project ID', { max: 64 });
  }
  const saved = await db.createTask(task);
  res.status(201).json(saved);
}

async function update(req, res) {
  const oldId = asText(req.params.id, 'Task ID', { max: 64 });
  const task = normalizeTask(req.body);
  if (req.body?.projectId || req.query?.projectId) {
    task.projectId = asText(req.body?.projectId || req.query?.projectId, 'Project ID', { max: 64 });
  }
  const saved = await db.updateTask(oldId, task);
  res.json(saved);
}

async function patchStatus(req, res) {
  const id = asText(req.params.id, 'Task ID', { max: 64 });
  const status = asEnum(req.body?.status, 'Status', STATUSES);
  const pct = asInt(req.body?.pct, 'Progress', 0, 100);
  const saved = await db.updateTaskStatus(id, status, pct);
  res.json(saved);
}

async function remove(req, res) {
  const id = asText(req.params.id, 'Task ID', { max: 64 });
  await db.deleteTask(id);
  res.json({ ok: true });
}

async function carryOver(req, res) {
  const id = asText(req.params.id, 'Task ID', { max: 64 });
  const result = await db.carryOverTask(id);
  res.status(201).json(result);
}

module.exports = { create, update, patchStatus, remove, carryOver };
