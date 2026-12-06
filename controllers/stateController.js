const db = require('../lib/db');
const { normalizeState } = require('../lib/validate');

async function getState(req, res) {
  res.json(await db.getState());
}

async function replaceState(req, res) {
  const next = normalizeState(req.body);
  await db.replaceAll(next.sprints, next.tasks);
  res.json(await db.getState());
}

async function resetState(req, res) {
  res.json(await db.resetState());
}

module.exports = { getState, replaceState, resetState };
