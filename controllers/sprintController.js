const db = require('../lib/db');
const { normalizeSprintList } = require('../lib/validate');

async function save(req, res) {
  const projectId = req.query.projectId
    ? String(req.query.projectId).trim()
    : (req.body?.projectId ? String(req.body.projectId).trim() : null);
  const sprints = normalizeSprintList(req.body?.sprints);
  const saved = await db.replaceSprints(projectId, sprints);
  res.json({ sprints: saved });
}

module.exports = { save };
