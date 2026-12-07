const db = require('../lib/db');
const { normalizeProject, asText } = require('../lib/validate');

async function list(req, res) {
  const projects = await db.listProjects();
  res.json({ projects });
}

async function create(req, res) {
  const project = normalizeProject(req.body);
  const saved = await db.createProject(project);
  res.status(201).json({ project: saved });
}

async function update(req, res) {
  const oldId = asText(req.params.id, 'Project ID', { max: 64 });
  const project = normalizeProject(req.body);
  const saved = await db.updateProject(oldId, project);
  res.json({ project: saved });
}

async function remove(req, res) {
  const id = asText(req.params.id, 'Project ID', { max: 64 });
  await db.deleteProject(id);
  res.json({ ok: true });
}

module.exports = { list, create, update, remove };
