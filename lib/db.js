const { neon } = require('@neondatabase/serverless');
const { httpError } = require('./http');
const seedData = require('./seedData');
const { migrateExecutors } = require('./migrate');

let sqlClient = null;
let initPromise = null;

function getSql() {
  if (!process.env.DATABASE_URL) {
    throw httpError(503, 'DATABASE_URL belum diatur. Isi connection string Neon di file .env atau environment Vercel.');
  }
  if (!sqlClient) sqlClient = neon(process.env.DATABASE_URL);
  return sqlClient;
}

function rethrow(err) {
  const code = err.code || err.cause?.code;
  if (code === '23505') throw httpError(409, 'ID sudah digunakan');
  throw err;
}

function asDate(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : '';
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function mapSprint(row) {
  return {
    id: row.id,
    name: row.name,
    goal: row.goal || '',
    start: asDate(row.start_date),
    end: asDate(row.end_date),
  };
}

function mapTask(row) {
  return {
    id: row.id,
    sprintId: row.sprint_id,
    name: row.name,
    category: row.category,
    pic: row.pic,
    priority: row.priority,
    status: row.status,
    sp: Number(row.sp),
    pct: Number(row.pct),
    start: asDate(row.start_date),
    due: asDate(row.due_date),
    note: row.note || '',
  };
}

function mapExecutor(row) {
  return {
    id: Number(row.id),
    name: row.name,
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at,
  };
}

function sprintInsert(sql, sprint, index) {
  return sql`
    INSERT INTO sprints (id, name, goal, start_date, end_date, sort_order)
    VALUES (${sprint.id}, ${sprint.name}, ${sprint.goal}, ${sprint.start}, ${sprint.end}, ${index})
  `;
}

function taskInsert(sql, task, index) {
  return sql`
    INSERT INTO tasks (
      id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
    ) VALUES (
      ${task.id}, ${task.sprintId}, ${task.name}, ${task.category}, ${task.pic}, ${task.priority},
      ${task.status}, ${task.sp}, ${task.pct}, ${task.start}, ${task.due}, ${task.note}, ${index}
    )
  `;
}

async function ensureReady() {
  const sql = getSql();
  await sql.transaction([
    sql`CREATE TABLE IF NOT EXISTS sprints (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      goal TEXT NOT NULL DEFAULT '',
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    )`,
    sql`CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      sprint_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      pic TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      sp INTEGER NOT NULL,
      pct INTEGER NOT NULL,
      start_date DATE NOT NULL,
      due_date DATE NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    )`,
    sql`CREATE INDEX IF NOT EXISTS tasks_sprint_id_idx ON tasks (sprint_id)`,
    sql`CREATE INDEX IF NOT EXISTS sprints_sort_order_idx ON sprints (sort_order)`,
    sql`CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
  ]);

  const seeded = await sql`SELECT value FROM app_meta WHERE key = 'seeded'`;
  if (seeded.length === 0) {
    const queries = [
      ...seedData.sprints.map((sprint, index) => sql`
        INSERT INTO sprints (id, name, goal, start_date, end_date, sort_order)
        VALUES (${sprint.id}, ${sprint.name}, ${sprint.goal}, ${sprint.start}, ${sprint.end}, ${index})
        ON CONFLICT (id) DO NOTHING
      `),
      ...seedData.tasks.map((task, index) => sql`
        INSERT INTO tasks (
          id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
        ) VALUES (
          ${task.id}, ${task.sprintId}, ${task.name}, ${task.category}, ${task.pic}, ${task.priority},
          ${task.status}, ${task.sp}, ${task.pct}, ${task.start}, ${task.due}, ${task.note}, ${index}
        )
        ON CONFLICT (id) DO NOTHING
      `),
      sql`INSERT INTO app_meta (key, value) VALUES ('seeded', '1') ON CONFLICT (key) DO NOTHING`,
    ];
    await sql.transaction(queries);
  }

  await migrateExecutors(sql);
}

function ready() {
  if (!initPromise) {
    initPromise = ensureReady().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function getState() {
  await ready();
  const sql = getSql();
  const [sprints, tasks, executors] = await sql.transaction([
    sql`SELECT id, name, goal, start_date, end_date FROM sprints ORDER BY sort_order ASC, id ASC`,
    sql`SELECT id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note
        FROM tasks ORDER BY sort_order ASC, id ASC`,
    sql`SELECT id, name, is_active, sort_order, created_at
        FROM executor WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC`,
  ]);
  return {
    sprints: sprints.map(mapSprint),
    tasks: tasks.map(mapTask),
    executors: executors.map(mapExecutor),
  };
}

async function replaceAll(sprints, tasks) {
  const sql = getSql();
  const queries = [
    sql`DELETE FROM tasks`,
    sql`DELETE FROM sprints`,
    ...sprints.map((sprint, index) => sprintInsert(sql, sprint, index)),
    ...tasks.map((task, index) => taskInsert(sql, task, index)),
  ];
  try {
    await sql.transaction(queries);
  } catch (err) {
    rethrow(err);
  }
}

async function replaceSprints(sprints) {
  await ready();
  const sql = getSql();
  const queries = [
    sql`DELETE FROM sprints`,
    ...sprints.map((sprint, index) => sprintInsert(sql, sprint, index)),
  ];
  try {
    await sql.transaction(queries);
  } catch (err) {
    rethrow(err);
  }
  return sprints;
}

async function assertSprintExists(sql, sprintId) {
  const rows = await sql`SELECT id FROM sprints WHERE id = ${sprintId} LIMIT 1`;
  if (!rows.length) throw httpError(400, 'Sprint tidak ditemukan');
}

async function createTask(task) {
  await ready();
  const sql = getSql();
  await assertSprintExists(sql, task.sprintId);
  try {
    const rows = await sql`
      INSERT INTO tasks (
        id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
      ) VALUES (
        ${task.id}, ${task.sprintId}, ${task.name}, ${task.category}, ${task.pic}, ${task.priority},
        ${task.status}, ${task.sp}, ${task.pct}, ${task.start}, ${task.due}, ${task.note},
        (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tasks)
      )
      RETURNING *
    `;
    return mapTask(rows[0]);
  } catch (err) {
    rethrow(err);
  }
}

async function updateTask(oldId, task) {
  await ready();
  const sql = getSql();
  await assertSprintExists(sql, task.sprintId);
  try {
    const rows = await sql`
      UPDATE tasks SET
        id = ${task.id},
        sprint_id = ${task.sprintId},
        name = ${task.name},
        category = ${task.category},
        pic = ${task.pic},
        priority = ${task.priority},
        status = ${task.status},
        sp = ${task.sp},
        pct = ${task.pct},
        start_date = ${task.start},
        due_date = ${task.due},
        note = ${task.note}
      WHERE id = ${oldId}
      RETURNING *
    `;
    if (!rows.length) throw httpError(404, 'Task tidak ditemukan');
    return mapTask(rows[0]);
  } catch (err) {
    if (err.expose) throw err;
    rethrow(err);
  }
}

async function updateTaskStatus(id, status, pct) {
  await ready();
  const sql = getSql();
  const rows = await sql`
    UPDATE tasks SET status = ${status}, pct = ${pct}
    WHERE id = ${id}
    RETURNING *
  `;
  if (!rows.length) throw httpError(404, 'Task tidak ditemukan');
  return mapTask(rows[0]);
}

async function deleteTask(id) {
  await ready();
  const sql = getSql();
  const rows = await sql`DELETE FROM tasks WHERE id = ${id} RETURNING id`;
  if (!rows.length) throw httpError(404, 'Task tidak ditemukan');
}

async function carryOverTask(id) {
  await ready();
  const sql = getSql();

  const taskRows = await sql`SELECT * FROM tasks WHERE id = ${id} LIMIT 1`;
  if (!taskRows.length) throw httpError(404, 'Task tidak ditemukan');
  const source = mapTask(taskRows[0]);

  if (source.status === 'Complete') {
    throw httpError(400, 'Task yang sudah Complete tidak dapat di-carry over');
  }

  const currentSprintRows = await sql`
    SELECT id, name, sort_order FROM sprints WHERE id = ${source.sprintId} LIMIT 1
  `;
  if (!currentSprintRows.length) {
    throw httpError(404, 'Sprint asal task tidak ditemukan');
  }
  const currentSprint = currentSprintRows[0];

  const nextSprintRows = await sql`
    SELECT id, name, start_date, end_date, sort_order
    FROM sprints
    WHERE sort_order > ${currentSprint.sort_order}
       OR (sort_order = ${currentSprint.sort_order} AND id > ${currentSprint.id})
    ORDER BY sort_order ASC, id ASC
    LIMIT 1
  `;
  if (!nextSprintRows.length) {
    throw httpError(400, 'Sprint berikutnya tidak ditemukan untuk carry over');
  }
  const nextSprint = nextSprintRows[0];

  const existingIds = await sql`SELECT id FROM tasks`;
  const idSet = new Set(existingIds.map(r => r.id));
  const maxNum = existingIds.reduce((max, r) => {
    const m = String(r.id).match(/(\d+)$/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);

  let nextNum = maxNum + 1;
  let newId = `TSK-${String(nextNum).padStart(2, '0')}`;
  while (idSet.has(newId)) {
    nextNum += 1;
    newId = `TSK-${String(nextNum).padStart(2, '0')}`;
  }

  try {
    const inserted = await sql`
      INSERT INTO tasks (
        id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
      ) VALUES (
        ${newId}, ${nextSprint.id}, ${source.name}, ${source.category}, ${source.pic}, ${source.priority},
        ${source.status}, ${source.sp}, ${source.pct}, ${source.start}, ${source.due}, ${source.note},
        (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tasks)
      )
      RETURNING *
    `;
    return {
      task: mapTask(inserted[0]),
      nextSprint: { id: nextSprint.id, name: nextSprint.name },
    };
  } catch (err) {
    rethrow(err);
  }
}

async function resetState() {
  await ready();
  await replaceAll(seedData.sprints, seedData.tasks);
  return getState();
}

async function listExecutors({ includeInactive = false } = {}) {
  await ready();
  const sql = getSql();
  const rows = includeInactive
    ? await sql`SELECT id, name, is_active, sort_order, created_at FROM executor ORDER BY sort_order ASC, name ASC`
    : await sql`SELECT id, name, is_active, sort_order, created_at FROM executor WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC`;
  return rows.map(mapExecutor);
}

async function createExecutor(executor) {
  await ready();
  const sql = getSql();
  try {
    const rows = await sql`
      INSERT INTO executor (name, is_active, sort_order)
      VALUES (${executor.name}, ${executor.isActive}, ${executor.sortOrder})
      RETURNING id, name, is_active, sort_order, created_at
    `;
    return mapExecutor(rows[0]);
  } catch (err) {
    rethrow(err);
  }
}

async function updateExecutor(id, executor) {
  await ready();
  const sql = getSql();
  try {
    const rows = await sql`
      UPDATE executor SET
        name = ${executor.name},
        is_active = ${executor.isActive},
        sort_order = ${executor.sortOrder}
      WHERE id = ${id}
      RETURNING id, name, is_active, sort_order, created_at
    `;
    if (!rows.length) throw httpError(404, 'Executor tidak ditemukan');
    return mapExecutor(rows[0]);
  } catch (err) {
    if (err.expose) throw err;
    rethrow(err);
  }
}

async function deleteExecutor(id) {
  await ready();
  const sql = getSql();
  const rows = await sql`DELETE FROM executor WHERE id = ${id} RETURNING id`;
  if (!rows.length) throw httpError(404, 'Executor tidak ditemukan');
}

module.exports = {
  ready,
  getState,
  replaceAll,
  replaceSprints,
  createTask,
  updateTask,
  updateTaskStatus,
  deleteTask,
  carryOverTask,
  listExecutors,
  createExecutor,
  updateExecutor,
  deleteExecutor,
  resetState,
};
