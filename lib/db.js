const { neon } = require('@neondatabase/serverless');
const { httpError } = require('./http');
const seedData = require('./seedData');
const { DEFAULT_PROJECT, runMigrations } = require('./migrate');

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

function mapProject(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    status: row.status || 'Active',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sprintCount: row.sprint_count !== undefined ? Number(row.sprint_count) : undefined,
    taskCount: row.task_count !== undefined ? Number(row.task_count) : undefined,
    doneCount: row.done_count !== undefined ? Number(row.done_count) : undefined,
    totalSp: row.total_sp !== undefined ? Number(row.total_sp) : undefined,
    progressPct: row.progress_pct !== undefined ? Number(row.progress_pct) : undefined,
  };
}

function mapSprint(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    goal: row.goal || '',
    start: asDate(row.start_date),
    end: asDate(row.end_date),
  };
}

function mapTask(row) {
  return {
    id: row.id,
    projectId: row.project_id,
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

function mapUser(row) {
  return {
    id: Number(row.id),
    username: row.username,
    role: row.role,
    isActive: Boolean(row.is_active),
    executorId: Number(row.executor_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    executor: {
      id: Number(row.executor_id),
      name: row.executor_name,
      isActive: Boolean(row.executor_is_active),
      sortOrder: Number(row.executor_sort_order),
    },
  };
}

function sprintInsert(sql, sprint, index, projectId) {
  return sql`
    INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, sort_order)
    VALUES (${sprint.id}, ${projectId}, ${sprint.name}, ${sprint.goal}, ${sprint.start}, ${sprint.end}, ${index})
  `;
}

function taskInsert(sql, task, index, projectId) {
  return sql`
    INSERT INTO tasks (
      id, project_id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
    ) VALUES (
      ${task.id}, ${projectId}, ${task.sprintId}, ${task.name}, ${task.category}, ${task.pic}, ${task.priority},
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

  await runMigrations(sql);

  const seeded = await sql`SELECT value FROM app_meta WHERE key = 'seeded'`;
  if (seeded.length === 0) {
    const queries = [
      ...seedData.sprints.map((sprint, index) => sql`
        INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, sort_order)
        VALUES (${sprint.id}, ${DEFAULT_PROJECT.id}, ${sprint.name}, ${sprint.goal}, ${sprint.start}, ${sprint.end}, ${index})
        ON CONFLICT (id) DO NOTHING
      `),
      ...seedData.tasks.map((task, index) => sql`
        INSERT INTO tasks (
          id, project_id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
        ) VALUES (
          ${task.id}, ${DEFAULT_PROJECT.id}, ${task.sprintId}, ${task.name}, ${task.category}, ${task.pic}, ${task.priority},
          ${task.status}, ${task.sp}, ${task.pct}, ${task.start}, ${task.due}, ${task.note}, ${index}
        )
        ON CONFLICT (id) DO NOTHING
      `),
      sql`INSERT INTO app_meta (key, value) VALUES ('seeded', '1') ON CONFLICT (key) DO NOTHING`,
    ];
    await sql.transaction(queries);
  }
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

async function resolveProjectId(sql, projectId) {
  if (projectId) {
    const rows = await sql`SELECT id, name, description, status, created_at, updated_at FROM projects WHERE id = ${projectId} LIMIT 1`;
    if (!rows.length) throw httpError(404, 'Project tidak ditemukan');
    return mapProject(rows[0]);
  }
  const rows = await sql`SELECT id, name, description, status, created_at, updated_at FROM projects ORDER BY created_at ASC, id ASC LIMIT 1`;
  if (!rows.length) throw httpError(404, 'Belum ada project');
  return mapProject(rows[0]);
}

async function getState(projectId = null) {
  await ready();
  const sql = getSql();
  const activeProject = await resolveProjectId(sql, projectId);
  const [projects, sprints, tasks, executors] = await sql.transaction([
    sql`SELECT id, name, description, status, created_at, updated_at FROM projects ORDER BY created_at ASC, id ASC`,
    sql`SELECT id, project_id, name, goal, start_date, end_date
        FROM sprints WHERE project_id = ${activeProject.id} ORDER BY sort_order ASC, id ASC`,
    sql`SELECT id, project_id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note
        FROM tasks WHERE project_id = ${activeProject.id} ORDER BY sort_order ASC, id ASC`,
    sql`SELECT id, name, is_active, sort_order, created_at
        FROM executor WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC`,
  ]);
  return {
    project: activeProject,
    projects: projects.map(mapProject),
    sprints: sprints.map(mapSprint),
    tasks: tasks.map(mapTask),
    executors: executors.map(mapExecutor),
  };
}

async function replaceAll(projectId, sprints, tasks) {
  await ready();
  const sql = getSql();
  const activeProject = await resolveProjectId(sql, projectId);
  const queries = [
    sql`DELETE FROM tasks WHERE project_id = ${activeProject.id}`,
    sql`DELETE FROM sprints WHERE project_id = ${activeProject.id}`,
    ...sprints.map((sprint, index) => sprintInsert(sql, sprint, index, activeProject.id)),
    ...tasks.map((task, index) => taskInsert(sql, task, index, activeProject.id)),
  ];
  try {
    await sql.transaction(queries);
  } catch (err) {
    rethrow(err);
  }
}

async function replaceSprints(projectId, sprints) {
  await ready();
  const sql = getSql();
  const activeProject = await resolveProjectId(sql, projectId);
  const queries = [
    sql`DELETE FROM sprints WHERE project_id = ${activeProject.id}`,
    ...sprints.map((sprint, index) => sprintInsert(sql, sprint, index, activeProject.id)),
  ];
  try {
    await sql.transaction(queries);
  } catch (err) {
    rethrow(err);
  }
  return sprints.map(s => ({ ...s, projectId: activeProject.id }));
}

async function getSprintForTask(sql, sprintId, projectId = null) {
  const rows = projectId
    ? await sql`SELECT id, project_id FROM sprints WHERE id = ${sprintId} AND project_id = ${projectId} LIMIT 1`
    : await sql`SELECT id, project_id FROM sprints WHERE id = ${sprintId} LIMIT 1`;
  if (!rows.length) throw httpError(400, 'Sprint tidak ditemukan pada project ini');
  return rows[0];
}

async function createTask(task) {
  await ready();
  const sql = getSql();
  const sprint = await getSprintForTask(sql, task.sprintId, task.projectId || null);
  try {
    const rows = await sql`
      INSERT INTO tasks (
        id, project_id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
      ) VALUES (
        ${task.id}, ${sprint.project_id}, ${task.sprintId}, ${task.name}, ${task.category}, ${task.pic}, ${task.priority},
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
  const sprint = await getSprintForTask(sql, task.sprintId, task.projectId || null);
  try {
    const rows = await sql`
      UPDATE tasks SET
        id = ${task.id},
        project_id = ${sprint.project_id},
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
    SELECT id, project_id, name, sort_order
    FROM sprints
    WHERE id = ${source.sprintId} AND project_id = ${source.projectId}
    LIMIT 1
  `;
  if (!currentSprintRows.length) {
    throw httpError(404, 'Sprint asal task tidak ditemukan');
  }
  const currentSprint = currentSprintRows[0];

  const nextSprintRows = await sql`
    SELECT id, name, start_date, end_date, sort_order
    FROM sprints
    WHERE project_id = ${source.projectId}
      AND (
        sort_order > ${currentSprint.sort_order}
        OR (sort_order = ${currentSprint.sort_order} AND id > ${currentSprint.id})
      )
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
        id, project_id, sprint_id, name, category, pic, priority, status, sp, pct, start_date, due_date, note, sort_order
      ) VALUES (
        ${newId}, ${source.projectId}, ${nextSprint.id}, ${source.name}, ${source.category}, ${source.pic}, ${source.priority},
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

async function resetState(projectId = DEFAULT_PROJECT.id) {
  await ready();
  await replaceAll(projectId, seedData.sprints, seedData.tasks);
  return getState(projectId);
}

async function listProjects() {
  await ready();
  const sql = getSql();
  const rows = await sql`
    SELECT
      p.id,
      p.name,
      p.description,
      p.status,
      p.created_at,
      p.updated_at,
      COUNT(DISTINCT s.id) AS sprint_count,
      COUNT(DISTINCT t.id) AS task_count,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'Complete') AS done_count,
      COALESCE(SUM(t.sp), 0) AS total_sp,
      COALESCE(ROUND(AVG(t.pct)), 0) AS progress_pct
    FROM projects p
    LEFT JOIN sprints s ON s.project_id = p.id
    LEFT JOIN tasks t ON t.project_id = p.id
    GROUP BY p.id
    ORDER BY p.created_at ASC, p.id ASC
  `;
  return rows.map(mapProject);
}

async function createProject(project) {
  await ready();
  const sql = getSql();
  try {
    const rows = await sql`
      INSERT INTO projects (id, name, description, status)
      VALUES (${project.id}, ${project.name}, ${project.description}, ${project.status})
      RETURNING id, name, description, status, created_at, updated_at
    `;
    return mapProject(rows[0]);
  } catch (err) {
    rethrow(err);
  }
}

async function updateProject(oldId, project) {
  await ready();
  const sql = getSql();
  try {
    const rows = await sql`
      UPDATE projects SET
        id = ${project.id},
        name = ${project.name},
        description = ${project.description},
        status = ${project.status},
        updated_at = NOW()
      WHERE id = ${oldId}
      RETURNING id, name, description, status, created_at, updated_at
    `;
    if (!rows.length) throw httpError(404, 'Project tidak ditemukan');
    return mapProject(rows[0]);
  } catch (err) {
    if (err.expose) throw err;
    rethrow(err);
  }
}

async function deleteProject(id) {
  await ready();
  const sql = getSql();
  const rows = await sql`DELETE FROM projects WHERE id = ${id} RETURNING id`;
  if (!rows.length) throw httpError(404, 'Project tidak ditemukan');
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

function rethrowUserConflict(err) {
  const code = err.code || err.cause?.code;
  if (code === '23505') throw httpError(409, 'Username atau nama executor sudah digunakan');
  throw err;
}

async function findUserForLogin(username) {
  await ready();
  const sql = getSql();
  const rows = await sql`
    SELECT u.id, u.username, u.password_hash, u.role, u.is_active, u.executor_id, u.created_at, u.updated_at,
           e.name AS executor_name, e.is_active AS executor_is_active, e.sort_order AS executor_sort_order
    FROM users u
    JOIN executor e ON e.id = u.executor_id
    WHERE LOWER(u.username) = LOWER(${username})
    LIMIT 1
  `;
  if (!rows.length) return null;
  const row = rows[0];
  return {
    ...mapUser(row),
    passwordHash: row.password_hash,
  };
}

async function findUserById(id) {
  await ready();
  const sql = getSql();
  const rows = await sql`
    SELECT u.id, u.username, u.role, u.is_active, u.executor_id, u.created_at, u.updated_at,
           e.name AS executor_name, e.is_active AS executor_is_active, e.sort_order AS executor_sort_order
    FROM users u
    JOIN executor e ON e.id = u.executor_id
    WHERE u.id = ${id}
    LIMIT 1
  `;
  return rows.length ? mapUser(rows[0]) : null;
}

async function listUsers() {
  await ready();
  const sql = getSql();
  const rows = await sql`
    SELECT u.id, u.username, u.role, u.is_active, u.executor_id, u.created_at, u.updated_at,
           e.name AS executor_name, e.is_active AS executor_is_active, e.sort_order AS executor_sort_order
    FROM users u
    JOIN executor e ON e.id = u.executor_id
    ORDER BY e.sort_order ASC, LOWER(u.username) ASC
  `;
  return rows.map(mapUser);
}

async function createUserWithExecutor({ name, passwordHash, role, isActive, sortOrder }) {
  await ready();
  const sql = getSql();
  try {
    const rows = await sql`
      WITH new_ex AS (
        INSERT INTO executor (name, is_active, sort_order)
        VALUES (${name}, ${isActive}, ${sortOrder})
        RETURNING id, name, is_active, sort_order
      ),
      new_user AS (
        INSERT INTO users (username, password_hash, role, executor_id, is_active)
        SELECT new_ex.name, ${passwordHash}, ${role}, new_ex.id, ${isActive}
        FROM new_ex
        RETURNING id, username, role, executor_id, is_active, created_at, updated_at
      )
      SELECT u.id, u.username, u.role, u.is_active, u.executor_id, u.created_at, u.updated_at,
             e.name AS executor_name, e.is_active AS executor_is_active, e.sort_order AS executor_sort_order
      FROM new_user u
      JOIN new_ex e ON e.id = u.executor_id
    `;
    return mapUser(rows[0]);
  } catch (err) {
    rethrowUserConflict(err);
  }
}

async function updateUserWithExecutor(id, { name, passwordHash, role, isActive, sortOrder }) {
  await ready();
  const sql = getSql();
  try {
    const rows = await sql`
      WITH upd_ex AS (
        UPDATE executor e
        SET name = ${name}, is_active = ${isActive}, sort_order = ${sortOrder}
        FROM users u
        WHERE u.id = ${id} AND e.id = u.executor_id
        RETURNING e.id, e.name, e.is_active, e.sort_order
      ),
      upd_user AS (
        UPDATE users u
        SET username = upd_ex.name,
            role = ${role},
            is_active = ${isActive},
            password_hash = COALESCE(${passwordHash}, u.password_hash),
            updated_at = NOW()
        FROM upd_ex
        WHERE u.id = ${id}
        RETURNING u.id, u.username, u.role, u.executor_id, u.is_active, u.created_at, u.updated_at
      )
      SELECT u.id, u.username, u.role, u.is_active, u.executor_id, u.created_at, u.updated_at,
             e.name AS executor_name, e.is_active AS executor_is_active, e.sort_order AS executor_sort_order
      FROM upd_user u
      JOIN upd_ex e ON e.id = u.executor_id
    `;
    if (!rows.length) throw httpError(404, 'User tidak ditemukan');
    return mapUser(rows[0]);
  } catch (err) {
    if (err.expose) throw err;
    rethrowUserConflict(err);
  }
}

async function updateOwnProfile(userId, { name, passwordHash }) {
  await ready();
  const sql = getSql();
  try {
    const rows = await sql`
      WITH upd_ex AS (
        UPDATE executor e
        SET name = ${name}
        FROM users u
        WHERE u.id = ${userId} AND e.id = u.executor_id
        RETURNING e.id, e.name, e.is_active, e.sort_order
      ),
      upd_user AS (
        UPDATE users u
        SET username = upd_ex.name,
            password_hash = COALESCE(${passwordHash}, u.password_hash),
            updated_at = NOW()
        FROM upd_ex
        WHERE u.id = ${userId}
        RETURNING u.id, u.username, u.role, u.executor_id, u.is_active, u.created_at, u.updated_at
      )
      SELECT u.id, u.username, u.role, u.is_active, u.executor_id, u.created_at, u.updated_at,
             e.name AS executor_name, e.is_active AS executor_is_active, e.sort_order AS executor_sort_order
      FROM upd_user u
      JOIN upd_ex e ON e.id = u.executor_id
    `;
    if (!rows.length) throw httpError(404, 'User tidak ditemukan');
    return mapUser(rows[0]);
  } catch (err) {
    if (err.expose) throw err;
    rethrowUserConflict(err);
  }
}

async function deleteUserWithExecutor(id) {
  await ready();
  const sql = getSql();
  const rows = await sql`
    WITH del_user AS (
      DELETE FROM users WHERE id = ${id} RETURNING id, executor_id
    ),
    del_ex AS (
      DELETE FROM executor WHERE id IN (SELECT executor_id FROM del_user) RETURNING id
    )
    SELECT id FROM del_user
  `;
  if (!rows.length) throw httpError(404, 'User tidak ditemukan');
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
  findUserForLogin,
  findUserById,
  listUsers,
  createUserWithExecutor,
  updateUserWithExecutor,
  updateOwnProfile,
  deleteUserWithExecutor,
  listProjects,
  createProject,
  updateProject,
  deleteProject,
  resetState,
};
