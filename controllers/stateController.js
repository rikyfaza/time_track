const db = require('../lib/db');
const { normalizeState } = require('../lib/validate');

async function getState(req, res) {
  const projectId = req.query.projectId ? String(req.query.projectId).trim() : null;
  res.json(await db.getState(projectId));
}

async function replaceState(req, res) {
  const projectId = req.query.projectId ? String(req.query.projectId).trim() : (req.body?.projectId ? String(req.body.projectId).trim() : null);
  const next = normalizeState(req.body);
  await db.replaceAll(projectId, next.sprints, next.tasks);
  res.json(await db.getState(projectId));
}

async function resetState(req, res) {
  const projectId = req.query.projectId ? String(req.query.projectId).trim() : undefined;
  res.json(await db.resetState(projectId));
}

module.exports = { getState, replaceState, resetState };
