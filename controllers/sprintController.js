const db = require('../lib/db');
const { normalizeSprintList } = require('../lib/validate');

async function save(req, res) {
  const sprints = normalizeSprintList(req.body?.sprints);
  await db.replaceSprints(sprints);
  res.json({ sprints });
}

module.exports = { save };
